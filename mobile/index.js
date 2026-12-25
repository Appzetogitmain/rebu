/**
 * @format
 */

import { AppRegistry } from 'react-native';
import App from './App';
import { name as appName } from './app.json';
import { ongoingCallTask } from './src/utils/callAlerts';

AppRegistry.registerComponent(appName, () => App);
// Runs for as long as a call does (android OngoingCallService.kt).
AppRegistry.registerHeadlessTask('RebuOngoingCall', () => ongoingCallTask);
