// Host application: one scrolling form, then it goes to admin review.
//
// Two ways in, same form:
//   'apply'  — a signed-in user applies from Become a host. POST /host/application.
//   'signup' — a number that just passed OTP picked "Host" on the role chooser.
//              There is no account yet, so it runs on the signup token and posts
//              to /signup/host; approval is what creates her account.
import React, { useState } from 'react';
import {
  Alert,
  Image,
  Pressable,
  StyleSheet,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import { post, signupApi, uploadImage } from '../../api/client';
import {
  Building2,
  UserPlus,
  Camera,
  Check,
  IdCard,
  Lock,
  Plus,
  ShieldCheck,
  X,
} from 'lucide-react-native';
import { colors, fonts, radius, spacing } from '../../theme';
import { useApp } from '../../context/AppContext';
import { takePhoto } from '../../utils/camera';
import { GENDER_OPTIONS, womenOnly } from '../../utils/hosting';
import { featureOn } from '../../utils/appSettings';
import Screen from '../../components/Screen';
import Header from '../../components/Header';
import Txt from '../../components/Txt';
import Input from '../../components/Input';
import Button from '../../components/Button';
import Chip from '../../components/Chip';
import PhotoSourceSheet from '../../components/PhotoSourceSheet';
import RateChips from '../../components/RateChips';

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
// Aadhaar and PAN are both collected. Aadhaar carries a photo of the card;
// PAN is the number only.
const AADHAAR = {
  clean: v => v.replace(/\D/g, '').slice(0, 12),
  format: v => v.replace(/(\d{4})(?=\d)/g, '$1 '),
  isValid: v => /^\d{12}$/.test(v),
  error: 'Aadhaar is 12 digits',
};
const PAN = {
  clean: v => v.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10),
  isValid: v => /^[A-Z]{5}[0-9]{4}[A-Z]$/.test(v),
  error: 'PAN looks like ABCDE1234F',
};
const MAX_PHOTOS = 4;
const PHOTO_GAP = 12;

const ageFrom = (d, m, y) => {
  const dob = new Date(Number(y), Number(m) - 1, Number(d));
  if (
    !y ||
    y.length !== 4 ||
    dob.getDate() !== Number(d) ||
    dob.getMonth() !== Number(m) - 1
  )
    return null;
  const now = new Date();
  let age = now.getFullYear() - dob.getFullYear();
  const before =
    now.getMonth() < dob.getMonth() ||
    (now.getMonth() === dob.getMonth() && now.getDate() < dob.getDate());
  if (before) age -= 1;
  return age;
};

const shoot = async front => {
  const res = await takePhoto({
    mediaType: 'photo',
    cameraType: front ? 'front' : 'back',
    quality: 0.8,
    maxWidth: 1440,
    maxHeight: 1440,
  });
  if (res.didCancel) return null;
  if (res.errorCode) {
    Alert.alert('Camera unavailable', res.errorMessage || res.errorCode);
    return null;
  }
  return res.assets?.[0]?.uri || null;
};

function Section({ title, sub, children }) {
  return (
    <View style={styles.section}>
      <Txt variant="h3">{title}</Txt>
      {sub ? (
        <Txt variant="small" style={styles.sectionSub}>
          {sub}
        </Txt>
      ) : null}
      {children}
    </View>
  );
}

export default function HostApplyScreen({ navigation, route }) {
  const { user: me, hostApp, hostMaxRate, refreshHostApp, config } = useApp();
  // Applying straight after OTP: no account exists, so nothing is prefilled
  // from it and every call runs on the signup token.
  const signupToken = route.params?.signupToken || null;
  const signup = !!signupToken;
  const api = signup ? signupApi(signupToken) : null;
  const user = signup ? { name: '', bio: '', gender: null, photos: [] } : me;
  // Hosting is open to every gender. Only if an admin switched "Women only"
  // back on is the choice narrowed to Female.
  const onlyWomen = womenOnly(config);
  const genders = onlyWomen
    ? GENDER_OPTIONS.filter(g => g.value === 'Female')
    : GENDER_OPTIONS;
  // Resubmitting after a rejection: start from the saved answers.
  const prev = !signup && route.params?.resubmit ? hostApp.data || {} : {};
  // In sign-up mode the cap comes from the server with the rest of the rules;
  // otherwise it is the level her account has reached.
  const maxRate = (signup && route.params?.maxRate) || hostMaxRate;
  // Fixed pixel sizes: % widths + aspectRatio lay out unevenly in wrapped rows.
  const { width: screenW } = useWindowDimensions();
  const slotW = Math.floor((screenW - spacing.md * 2 - PHOTO_GAP) / 2);
  const slot = { width: slotW, height: Math.round(slotW * 1.25) };

  const [name, setName] = useState(prev.name || user.name || '');
  const [gender, setGender] = useState(
    womenOnly(config) ? 'Female' : prev.gender || user.gender || null,
  );
  const [dob, setDob] = useState(prev.dob || { d: '', m: '', y: '' });
  const [languages, setLanguages] = useState(
    prev.languages || ['Hindi', 'English'],
  );
  const [bio, setBio] = useState(prev.bio || user.bio || '');

  const [photos, setPhotos] = useState(
    prev.photos || (user.photos || []).slice(0, 2),
  );
  const [picker, setPicker] = useState(false);

  const [aadhaar, setAadhaar] = useState('');
  const [aadhaarPhoto, setAadhaarPhoto] = useState(null);
  const [pan, setPan] = useState('');
  const aadhaarValid = AADHAAR.isValid(aadhaar);
  const panValid = PAN.isValid(pan);

  const [rates, setRates] = useState(prev.rates || { video: 40, voice: 20 });
  const [agency, setAgency] = useState(prev.agency || '');
  const [referral, setReferral] = useState(prev.referralCode || '');
  const [agreed, setAgreed] = useState(false);

  const age = ageFrom(dob.d, dob.m, dob.y);
  const valid =
    photos.length >= 1 &&
    name.trim().length >= 2 &&
    gender &&
    age !== null &&
    age >= 18 &&
    languages.length > 0 &&
    aadhaarValid &&
    !!aadhaarPhoto &&
    panValid &&
    agreed;

  const dobError =
    dob.y.length === 4 && age === null
      ? 'Enter a valid date'
      : age !== null && age < 18
      ? 'You must be 18 or older to host'
      : null;

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');

  const submit = async () => {
    setSubmitting(true);
    setSubmitError('');
    try {
      // Images go to the server first so reviewers can see them.
      const put = signup ? api.upload : uploadImage;
      const [photoUrls, idUrl] = await Promise.all([
        Promise.all(photos.map(put)),
        put(aadhaarPhoto),
      ]);
      const body = {
        name: name.trim(),
        gender,
        dob: `${dob.y}-${dob.m.padStart(2, '0')}-${dob.d.padStart(2, '0')}`,
        languages,
        bio: bio.trim(),
        photos: photoUrls,
        id: { type: 'Aadhaar', last4: aadhaar.slice(-4), photo: idUrl },
        pan,
        agencyCode: agency.trim() || null,
        referralCode: referral.trim() || null,
        rates,
      };
      if (signup) {
        const r = await api.applyAsHost(body);
        navigation.replace('HostPending', {
          phone: route.params?.phone,
          signupToken,
          application: r.application,
        });
      } else {
        await post('/host/application', body);
        await refreshHostApp();
        navigation.replace('HostStatus');
      }
    } catch (e) {
      setSubmitError(
        e.details?.length
          ? `${e.message} ${e.details.map(d => d.message).join(' · ')}`
          : e.message,
      );
    } finally {
      setSubmitting(false);
    }
  };

  const back = () => navigation.goBack();

  return (
    <Screen
      scroll
      edges={['top', 'bottom']}
      footer={
        <View>
          {submitError ? (
            <Txt
              variant="small"
              color={colors.danger}
              style={styles.submitError}
            >
              {submitError}
            </Txt>
          ) : null}
          <View style={styles.footer}>
            <Button
              title="Submit application"
              disabled={!valid || submitting}
              loading={submitting}
              style={styles.flex}
              onPress={submit}
            />
          </View>
        </View>
      }
    >
      <Header
        title="Host application"
        subtitle="Fill everything in, then send it for review."
        onBack={back}
      />

      <View style={styles.body}>
        <Section
          title="Profile photos"
          sub="Clear photos of your face, no filters or group shots. The first one is your cover."
        >
          <View style={styles.photos}>
            {Array.from({ length: MAX_PHOTOS }).map((_, i) =>
              photos[i] ? (
                <View key={i} style={[styles.photo, slot]}>
                  <Image
                    source={{ uri: photos[i] }}
                    style={StyleSheet.absoluteFill}
                  />
                  {i === 0 ? (
                    <View style={styles.cover}>
                      <Txt style={styles.coverText}>Cover</Txt>
                    </View>
                  ) : null}
                  <Pressable
                    style={styles.remove}
                    hitSlop={6}
                    onPress={() =>
                      setPhotos(ps => ps.filter((__, j) => j !== i))
                    }
                  >
                    <X size={14} color={colors.white} strokeWidth={3} />
                  </Pressable>
                </View>
              ) : (
                <Pressable
                  key={i}
                  style={[styles.photo, slot, styles.photoEmpty]}
                  onPress={() => setPicker(true)}
                >
                  <Plus size={26} color={colors.textMuted} />
                </Pressable>
              ),
            )}
          </View>
        </Section>

        <Input
          label="Display name"
          value={name}
          onChangeText={setName}
          maxLength={24}
        />

        <Section title="Gender">
          <View style={styles.chips}>
            {genders.map(g => (
              <Chip
                key={g.value}
                label={g.label}
                small
                selected={gender === g.value}
                onPress={() => setGender(g.value)}
              />
            ))}
          </View>
        </Section>

        <Section title="Date of birth" sub="Hosts must be 18 or older.">
          <View style={styles.dobRow}>
            {[
              ['d', 'DD', 2],
              ['m', 'MM', 2],
              ['y', 'YYYY', 4],
            ].map(([k, ph, len]) => (
              <TextInput
                key={k}
                value={dob[k]}
                onChangeText={v =>
                  setDob(o => ({ ...o, [k]: v.replace(/\D/g, '') }))
                }
                placeholder={ph}
                placeholderTextColor={colors.textFaint}
                keyboardType="number-pad"
                maxLength={len}
                style={[styles.dob, k === 'y' && styles.dobYear]}
              />
            ))}
          </View>
          {dobError ? (
            <Txt variant="small" color={colors.danger} style={styles.err}>
              {dobError}
            </Txt>
          ) : null}
        </Section>

        <Section title="Languages you speak">
          <View style={styles.chips}>
            {LANGUAGES.map(l => (
              <Chip
                key={l}
                label={l}
                small
                selected={languages.includes(l)}
                onPress={() =>
                  setLanguages(ls =>
                    ls.includes(l) ? ls.filter(x => x !== l) : [...ls, l],
                  )
                }
              />
            ))}
          </View>
        </Section>

        <Input
          label="About you (optional)"
          value={bio}
          onChangeText={setBio}
          multiline
          maxLength={140}
          placeholder="What do you like to talk about?"
          style={styles.section}
        />

        <Section
          title="Aadhaar card"
          sub="Needed to confirm your age and to pay you. Only our verification team sees it."
        >
          <Input
            label="Aadhaar number"
            icon={IdCard}
            value={AADHAAR.format(aadhaar)}
            onChangeText={v => setAadhaar(AADHAAR.clean(v))}
            placeholder="1234 5678 9012"
            keyboardType="number-pad"
            maxLength={14}
            error={aadhaar && !aadhaarValid ? AADHAAR.error : null}
          />
          <Txt variant="label" style={styles.idPhotoLabel}>
            Photo of the front side
          </Txt>
          <Pressable
            style={styles.idPhoto}
            onPress={async () => {
              const uri = await shoot(false);
              if (uri) setAadhaarPhoto(uri);
            }}
          >
            {aadhaarPhoto ? (
              <Image
                source={{ uri: aadhaarPhoto }}
                style={StyleSheet.absoluteFill}
              />
            ) : (
              <>
                <Camera size={26} color={colors.textMuted} />
                <Txt variant="small">Tap to photograph your Aadhaar</Txt>
              </>
            )}
          </Pressable>
        </Section>
        <Section title="PAN card">
          <Input
            label="PAN number"
            icon={IdCard}
            value={pan}
            onChangeText={v => setPan(PAN.clean(v))}
            placeholder="ABCDE1234F"
            autoCapitalize="characters"
            autoCorrect={false}
            maxLength={10}
            error={pan && !panValid ? PAN.error : null}
          />
        </Section>
        <View style={styles.secure}>
          <ShieldCheck size={16} color={colors.success} />
          <Txt variant="small" style={styles.flex}>
            Encrypted and never shown to other users.
          </Txt>
        </View>

        <Section
          title="Video call price"
          sub="Coins per minute users pay to video call you."
        >
          <RateChips
            kind="video"
            value={rates.video}
            maxRate={maxRate}
            onChange={v => setRates(r => ({ ...r, video: v }))}
          />
        </Section>
        <Section
          title="Voice call price"
          sub="Coins per minute for voice calls."
        >
          <RateChips
            kind="voice"
            value={rates.voice}
            maxRate={maxRate}
            onChange={v => setRates(r => ({ ...r, voice: v }))}
          />
          <View style={styles.lockNote}>
            <Lock size={13} color={colors.textMuted} />
            <Txt variant="tiny">
              Higher prices unlock as your host level grows. You can change
              prices anytime in Host Center.
            </Txt>
          </View>
        </Section>
        {featureOn(config, 'agencies') ? (
          <Input
            label="Agency code (optional)"
            icon={Building2}
            placeholder="e.g. STAR1048"
            autoCapitalize="characters"
            value={agency}
            onChangeText={v => setAgency(v.toUpperCase())}
            style={styles.section}
          />
        ) : null}
        <Input
          label="Referral code (optional)"
          icon={UserPlus}
          placeholder="The code of whoever invited you"
          autoCapitalize="characters"
          value={referral}
          onChangeText={v => setReferral(v.toUpperCase())}
          style={styles.section}
        />
        <Pressable style={styles.agree} onPress={() => setAgreed(a => !a)}>
          <View style={[styles.box, agreed && styles.boxOn]}>
            {agreed ? (
              <Check size={15} color={colors.white} strokeWidth={3} />
            ) : null}
          </View>
          <Txt variant="small" style={styles.flex}>
            I’m 18+, the photos and ID are mine, and I agree to the{' '}
            <Txt
              variant="small"
              color={colors.primary}
              onPress={() =>
                navigation.navigate('Content', { page: 'terms' })
              }
            >
              host rules
            </Txt>{' '}
            (no nudity, no sharing contact details, be respectful).
          </Txt>
        </Pressable>
      </View>

      <PhotoSourceSheet
        visible={picker}
        onClose={() => setPicker(false)}
        onPicked={uri => setPhotos(ps => [...ps, uri].slice(0, MAX_PHOTOS))}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  submitError: { paddingHorizontal: spacing.md, paddingTop: 8 },
  flex: { flex: 1 },
  body: { paddingHorizontal: spacing.md, paddingBottom: 12 },
  footer: {
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: spacing.md,
    paddingTop: 10,
  },
  section: { marginTop: 20 },
  sectionSub: { marginTop: 2 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },
  dobRow: { flexDirection: 'row', gap: 10, marginTop: 10 },
  dob: {
    width: 64,
    height: 50,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceMuted,
    textAlign: 'center',
    fontFamily: fonts.semibold,
    fontSize: 17,
    color: colors.ink,
  },
  dobYear: { width: 92 },
  err: { marginTop: 6 },
  photos: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: PHOTO_GAP,
    marginTop: 12,
  },
  photo: {
    borderRadius: radius.md,
    overflow: 'hidden',
    backgroundColor: colors.surfaceMuted,
  },
  photoEmpty: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: colors.borderStrong,
  },
  cover: {
    position: 'absolute',
    left: 8,
    bottom: 8,
    paddingHorizontal: 8,
    height: 22,
    borderRadius: 11,
    backgroundColor: colors.ink,
    justifyContent: 'center',
  },
  coverText: { fontFamily: fonts.bold, fontSize: 11, color: colors.white },
  remove: {
    position: 'absolute',
    top: 8,
    right: 8,
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: 'rgba(0,0,0,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  idPhotoLabel: { marginTop: 18 },
  idPhoto: {
    height: 180,
    marginTop: 10,
    borderRadius: radius.md,
    overflow: 'hidden',
    backgroundColor: colors.surfaceMuted,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  secure: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 14 },
  lockNote: { flexDirection: 'row', gap: 6, marginTop: 10, paddingRight: 10 },
  agree: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    marginTop: 22,
  },
  box: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  boxOn: { backgroundColor: colors.primary, borderColor: colors.primary },
});
