import { registerRootComponent } from 'expo';
import * as ScreenCapture from 'expo-screen-capture';
import { Platform } from 'react-native';

import App from './App';

// Nativer Blur fürs App-Wechsler-Bild, so früh wie möglich: Ein React-Effekt liefe erst nach
// dem ersten kompletten Aufbau der Oberfläche – bis dahin wäre der Depotwert im Wechsler
// sichtbar. Hier läuft der Aufruf schon beim Laden des Bundles, bevor React rendert; solange
// ist nur der Splash zu sehen, und der darf scharf bleiben.
if (Platform.OS === 'ios') {
  ScreenCapture.enableAppSwitcherProtectionAsync(1).catch(() => {
    // Ältere Laufzeit ohne das Modul: dann bleibt es beim JS-Vorhang
  });
}

// registerRootComponent calls AppRegistry.registerComponent('main', () => App);
// It also ensures that whether you load the app in Expo Go or in a native build,
// the environment is set up appropriately
registerRootComponent(App);
