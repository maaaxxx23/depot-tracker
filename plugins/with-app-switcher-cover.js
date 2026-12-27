// Config-Plugin: Legt beim Fokusverlust nativ den Splash-Screen über das Fenster,
// damit das App-Wechsler-Bild nie Depotzahlen zeigt – unabhängig davon, wie
// beschäftigt der JavaScript-Thread gerade ist (z. B. direkt nach dem Kaltstart).
// Der frühere Blur von expo-screen-capture war zuverlässig, sah aber grau aus;
// diese Abdeckung sieht aus wie der Splash (Hintergrundfarbe + Logo, hell/dunkel).
// Greift nur in echten Builds (EAS prebuild); in Expo Go bleibt der JS-Vorhang.
const { withAppDelegate } = require('expo/config-plugins');

const START_CALL = 'AppSwitcherCover.shared.start()';
const RETURN_LINE = 'return super.application(application, didFinishLaunchingWithOptions: launchOptions)';

const SWIFT_CLASS = `
// Vom Config-Plugin ./plugins/with-app-switcher-cover.js eingefügt:
// Splash-Abdeckung fürs App-Wechsler-Bild. UIApplication-Benachrichtigungen
// kommen auch im Scene-Lebenszyklus (expo-screen-capture nutzt dieselben).
class AppSwitcherCover {
  static let shared = AppSwitcherCover()
  private var cover: UIView?

  func start() {
    let center = NotificationCenter.default
    center.addObserver(forName: UIApplication.willResignActiveNotification, object: nil, queue: .main) { [weak self] _ in
      self?.show()
    }
    center.addObserver(forName: UIApplication.didBecomeActiveNotification, object: nil, queue: .main) { [weak self] _ in
      self?.hide()
    }
  }

  private var frontWindow: UIWindow? {
    let windows = UIApplication.shared.connectedScenes
      .compactMap { $0 as? UIWindowScene }
      .flatMap { $0.windows }
    return windows.first { $0.isKeyWindow } ?? windows.first
  }

  private func show() {
    guard cover == nil, let window = frontWindow else { return }
    let view = UIStoryboard(name: "SplashScreen", bundle: nil)
      .instantiateInitialViewController()?.view ?? UIView()
    if view.backgroundColor == nil {
      view.backgroundColor = UIColor.systemBackground
    }
    view.frame = window.bounds
    view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    window.addSubview(view)
    cover = view
  }

  private func hide() {
    cover?.removeFromSuperview()
    cover = nil
  }
}
`;

module.exports = function withAppSwitcherCover(config) {
  return withAppDelegate(config, (cfg) => {
    if (cfg.modResults.language !== 'swift') {
      throw new Error('with-app-switcher-cover: AppDelegate ist nicht Swift – Plugin anpassen.');
    }
    let src = cfg.modResults.contents;
    if (!src.includes(START_CALL)) {
      if (!src.includes(RETURN_LINE)) {
        throw new Error('with-app-switcher-cover: Einfügestelle in AppDelegate.swift nicht gefunden – Vorlage hat sich geändert.');
      }
      src = src.replace(RETURN_LINE, `${START_CALL}\n    ${RETURN_LINE}`);
      src += SWIFT_CLASS;
      cfg.modResults.contents = src;
    }
    return cfg;
  });
};
