import React, { useState } from 'react';
import { Alert, Dimensions, Image, Pressable, StyleSheet, View } from 'react-native';
import { Calendar, MapPin, Plus, User, X } from 'lucide-react-native';
import { colors, radius, spacing } from '../../theme';
import { INTERESTS } from '../../data/mock';
import { useApp } from '../../context/AppContext';
import { patch, uploadImage } from '../../api/client';
import Screen from '../../components/Screen';
import Header from '../../components/Header';
import Txt from '../../components/Txt';
import Input from '../../components/Input';
import Chip from '../../components/Chip';
import Button from '../../components/Button';
import PhotoSourceSheet from '../../components/PhotoSourceSheet';

// Fixed pixel sizes: percentage width + aspectRatio inside a wrapping row
// lays out incorrectly on Android.
const SLOT_W = (Dimensions.get('window').width - spacing.md * 2 - 20) / 3;

const LANGUAGES = [
  'Hindi',
  'English',
  'Tamil',
  'Telugu',
  'Bengali',
  'Marathi',
  'Kannada',
  'Malayalam',
  'Punjabi',
  'Gujarati',
];

// While typing, 15061999 becomes 15-06-1999 (the number pad has no separators).
const formatDob = v => {
  const d = v.replace(/\D/g, '').slice(0, 8);
  return [d.slice(0, 2), d.slice(2, 4), d.slice(4)].filter(Boolean).join('-');
};

// '2001-04-23' (or a Date) → '23-04-2001' for the field.
const dobToField = v => {
  if (!v) return '';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return '';
  return [d.getDate(), d.getMonth() + 1, d.getFullYear()]
    .map((n, i) => (i < 2 ? String(n).padStart(2, '0') : String(n)))
    .join('-');
};

// '23-04-2001' → '2001-04-23' (null while the date is incomplete).
const toIsoDate = v => {
  const [d, m, y] = v.split(/[^0-9]+/).filter(Boolean);
  if (!d || !m || !y || y.length !== 4) return null;
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
};

const ageOf = iso => {
  if (!iso) return null;
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return null;
  return Math.floor((Date.now() - t) / (365.25 * 864e5));
};

export default function EditProfileScreen({ navigation }) {
  const { user, applyServerUser, config } = useApp();
  const host = user.server?.host?.approved ? user.server.host : null;
  const needsApproval = !!host && config?.settings?.hostApply?.editApproval !== false;
  const edit = host?.edit?.status ? host.edit : null;
  const [form, setForm] = useState({
    ...user,
    photos: user.server?.photos?.length ? user.photos : [],
    dob: dobToField(user.server?.dob || user.dob),
    languages: user.server?.host?.languages || [],
    interests: user.server?.interests || [],
  });
  const [picker, setPicker] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));
  const dobIso = toIsoDate(form.dob);
  const age = ageOf(dobIso);
  const dobBad = form.dob.length >= 10 && (age === null || age < 18);
  const toggleLanguage = l =>
    set(
      'languages',
      form.languages.includes(l)
        ? form.languages.filter(x => x !== l)
        : [...form.languages, l].slice(0, 8),
    );
  const toggle = key =>
    set(
      'interests',
      form.interests.includes(key)
        ? form.interests.filter(i => i !== key)
        : [...form.interests, key].slice(0, 6),
    );

  const save = async () => {
    setBusy(true);
    setError('');
    try {
      // New photos are local files until uploaded.
      const photos = await Promise.all(form.photos.map(uploadImage));
      const r = await patch('/me', {
        name: form.name.trim(),
        city: form.city.trim(),
        bio: form.bio.trim(),
        ...(dobIso ? { dob: dobIso } : {}),
        ...(host ? { languages: form.languages } : { interests: form.interests }),
        photos,
      });
      applyServerUser(r.user);
      if (r.profileEdit === 'pending')
        Alert.alert(
          'Sent for approval',
          'REBU checks changes to your name, photos and bio. Users keep seeing your current profile until they’re approved.',
          [{ text: 'OK', onPress: () => navigation.goBack() }],
        );
      else navigation.goBack();
    } catch (e) {
      setError(
        e.details?.length
          ? `${e.message} ${e.details.map(d => d.message).join(' · ')}`
          : e.message,
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen
      scroll
      edges={['top', 'bottom']}
      footer={
        <View style={styles.footer}>
          {error ? (
            <Txt variant="small" color={colors.danger} style={styles.error}>
              {error}
            </Txt>
          ) : null}
          <Button
            title="Save changes"
            onPress={save}
            loading={busy}
            disabled={
              busy ||
              form.name.trim().length < 2 ||
              !form.photos.length ||
              dobBad
            }
          />
        </View>
      }
    >
      <Header title="Edit profile" />
      <View style={styles.body}>
        {edit?.status === 'pending' ? (
          <View style={[styles.notice, styles.noticeWait]}>
            <Txt variant="small" style={styles.noticeText}>
              Your last changes are waiting for approval. Users see your
              current profile until then.
            </Txt>
          </View>
        ) : edit?.status === 'rejected' ? (
          <View style={[styles.notice, styles.noticeBad]}>
            <Txt variant="small" style={styles.noticeText}>
              Your last changes weren’t approved
              {edit.reason ? `: ${edit.reason}` : '.'}
            </Txt>
          </View>
        ) : needsApproval ? (
          <Txt variant="small" color={colors.textMuted} style={styles.hint}>
            Changes to your name, photos and bio are checked by REBU before
            users see them.
          </Txt>
        ) : null}
        <Txt variant="label" style={styles.label}>
          Photos ({form.photos.length}/6)
        </Txt>
        <View style={styles.grid}>
          {Array.from({ length: 6 }).map((_, i) => {
            const uri = form.photos[i];
            return (
              <Pressable
                key={i}
                style={styles.slot}
                onPress={() => !uri && setPicker(true)}
              >
                {uri ? (
                  <>
                    <Image source={{ uri }} style={StyleSheet.absoluteFill} />
                    <Pressable
                      style={styles.remove}
                      onPress={() =>
                        set(
                          'photos',
                          form.photos.filter((_, j) => j !== i),
                        )
                      }
                    >
                      <X size={13} color={colors.white} strokeWidth={3} />
                    </Pressable>
                  </>
                ) : (
                  <View style={styles.add}>
                    <Plus size={22} color={colors.primary} />
                  </View>
                )}
              </Pressable>
            );
          })}
        </View>

        <Input
          label="Name"
          icon={User}
          value={form.name}
          onChangeText={v => set('name', v)}
          style={styles.field}
        />
        <Input
          label="City"
          icon={MapPin}
          value={form.city}
          onChangeText={v => set('city', v)}
          style={styles.field}
        />
        <Input
          label="Age"
          icon={Calendar}
          placeholder="DD-MM-YYYY"
          keyboardType="number-pad"
          maxLength={10}
          value={form.dob}
          onChangeText={v => set('dob', formatDob(v))}
          style={dobBad ? styles.fieldTight : styles.field}
        />
        {dobBad ? (
          <Txt variant="small" color={colors.danger} style={styles.hint}>
            You must be 18 or older to use REBU.
          </Txt>
        ) : age ? (
          <Txt variant="small" color={colors.textMuted} style={styles.ageHint}>
            Users see {age}, not your birthday.
          </Txt>
        ) : null}
        <Input
          label="About me"
          multiline
          maxLength={300}
          value={form.bio}
          onChangeText={v => set('bio', v)}
          style={styles.field}
        />

        {host ? (
          <>
            <Txt variant="label" style={styles.label}>
              Languages
            </Txt>
            <View style={[styles.wrap, styles.langs]}>
              {LANGUAGES.map(l => (
                <Chip
                  key={l}
                  small
                  label={l}
                  selected={form.languages.includes(l)}
                  onPress={() => toggleLanguage(l)}
                />
              ))}
            </View>
          </>
        ) : null}

        {!host ? (
          <>
            <Txt variant="label" style={styles.label}>
              Interests
            </Txt>
            <View style={styles.wrap}>
              {INTERESTS.map(i => (
                <Chip
                  key={i.key}
                  small
                  label={i.label}
                  emoji={i.emoji}
                  selected={form.interests.includes(i.key)}
                  onPress={() => toggle(i.key)}
                />
              ))}
            </View>
          </>
        ) : null}
      </View>
      <PhotoSourceSheet
        visible={picker}
        onClose={() => setPicker(false)}
        onPicked={uri => set('photos', [...form.photos, uri].slice(0, 6))}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  error: { marginBottom: 8 },
  notice: { borderRadius: radius.md, padding: 12, marginBottom: 14 },
  noticeWait: { backgroundColor: '#FFF6E0' },
  noticeBad: { backgroundColor: '#FDECEC' },
  noticeText: { color: colors.text },
  hint: { marginBottom: 12 },
  body: { paddingHorizontal: spacing.md, paddingTop: 4 },
  label: { marginBottom: 10 },
  field: { marginBottom: 16 },
  fieldTight: { marginBottom: 6 },
  ageHint: { marginTop: -10, marginBottom: 16 },
  langs: { marginBottom: 20 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 22 },
  slot: {
    width: SLOT_W,
    height: SLOT_W * 1.25,
    borderRadius: radius.md,
    overflow: 'hidden',
    backgroundColor: colors.surface,
  },
  add: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderStyle: 'dashed',
    borderColor: '#F4B6C9',
    borderRadius: radius.md,
    backgroundColor: '#FFF7FA',
  },
  remove: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: 'rgba(17,10,26,0.6)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  footer: {
    paddingHorizontal: spacing.md,
    paddingTop: 10,
    paddingBottom: 6,
    backgroundColor: colors.background,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
});
