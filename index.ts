import { registerRootComponent } from 'expo';

import App from './App';

// Das App-Wechsler-Bild schützt in echten Builds das Config-Plugin
// ./plugins/with-app-switcher-cover.js nativ (Splash-Abdeckung beim Fokusverlust).
// In Expo Go übernimmt der JS-Vorhang in src/ui/AppLock.tsx.

// registerRootComponent calls AppRegistry.registerComponent('main', () => App);
// It also ensures that whether you load the app in Expo Go or in a native build,
// the environment is set up appropriately
registerRootComponent(App);
