// Opens the phone camera for a photo. The manifest declares CAMERA (calls need
// it), so Android refuses to open the camera until the user has allowed it.
import { Alert, Linking, PermissionsAndroid, Platform } from 'react-native';
import { launchCamera } from 'react-native-image-picker';

async function ensureCameraPermission() {
  if (Platform.OS !== 'android') return true;
  const { PERMISSIONS, RESULTS } = PermissionsAndroid;
  const res = await PermissionsAndroid.request(PERMISSIONS.CAMERA);
  if (res === RESULTS.GRANTED) return true;
  if (res === RESULTS.NEVER_ASK_AGAIN) {
    // Android won't show its own prompt any more; only Settings can fix it.
    Alert.alert(
      'Allow camera access',
      'To take a photo, open Settings, tap Permissions and allow Camera.',
      [
        { text: 'Not now', style: 'cancel' },
        { text: 'Open Settings', onPress: () => Linking.openSettings() },
      ],
    );
  } else {
    Alert.alert(
      'Camera access needed',
      'Please allow the camera to take a photo.',
    );
  }
  return false;
}

/** Like launchCamera, but asks first. A refusal comes back as didCancel. */
export async function takePhoto(options) {
  if (!(await ensureCameraPermission())) return { didCancel: true };
  return launchCamera(options);
}
