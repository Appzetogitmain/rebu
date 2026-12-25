import { Alert, PermissionsAndroid, Platform } from 'react-native';
import { launchCamera } from 'react-native-image-picker';
import { takePhoto } from '../src/utils/camera';

jest.mock('react-native-image-picker', () => ({ launchCamera: jest.fn() }));

const { RESULTS } = PermissionsAndroid;
const photo = { assets: [{ uri: 'file://a.jpg' }] };

beforeEach(() => {
  Platform.OS = 'android';
  launchCamera.mockReset().mockResolvedValue(photo);
  jest.spyOn(Alert, 'alert').mockReset();
});

test('opens the camera once the permission is granted', async () => {
  jest.spyOn(PermissionsAndroid, 'request').mockResolvedValue(RESULTS.GRANTED);
  expect(await takePhoto({ mediaType: 'photo' })).toBe(photo);
  expect(PermissionsAndroid.request).toHaveBeenCalledWith(
    'android.permission.CAMERA',
  );
  expect(launchCamera).toHaveBeenCalledWith({ mediaType: 'photo' });
});

test.each([RESULTS.DENIED, RESULTS.NEVER_ASK_AGAIN])(
  'does not open the camera when the answer is %s',
  async answer => {
    jest.spyOn(PermissionsAndroid, 'request').mockResolvedValue(answer);
    expect(await takePhoto({})).toEqual({ didCancel: true });
    expect(launchCamera).not.toHaveBeenCalled();
    expect(Alert.alert).toHaveBeenCalledTimes(1);
  },
);
