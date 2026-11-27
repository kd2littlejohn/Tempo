// Optional built-in connection values. Both are public by design (they identify Tempo's
// Apps Script web app and its Google sign-in client; neither is a secret).
// Leave them empty to connect each device from More › Account & sync, or with a setup link.
// Filling them in means every device is connected automatically.
export const TEMPO_DEFAULTS = {
  url: '',      // https://script.google.com/macros/s/…/exec
  clientId: ''  // …apps.googleusercontent.com
};
