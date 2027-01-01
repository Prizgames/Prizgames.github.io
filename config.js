// ============================================================
// PRIZGAMES – CONFIGURACIÓN PWA / TWA
// ============================================================
window.CONFIG = {
  APP_SCRIPT_URL: 'https://script.google.com/macros/s/AKfycbz2cl8TwoqT8kFWWUq9f37wyk-RAnjqkLPKOYl-luqiJ9UJoRq0A2Tul4PqFfE1ZvLE/exec',
  APP_NAME: 'PrizGames',
  APP_SHORT_NAME: 'PrizGames',
  APP_DESCRIPTION: 'Gana y canjea créditos en PrizGames',
  APP_VERSION: '1.0.0',
  ICON_512: 'app_icon_512.png',
  ICON_192: 'app_icon_192.png',
  TOKEN_STORAGE_KEY: 'prizgames_token',
  USER_STORAGE_KEY: 'prizgames_user',
  DEVICE_KEY_STORAGE_KEY: 'prizgames_device_id',
  TOKEN_TTL_DAYS: 30,
  SECURITY_MESSAGES: {
    invalidToken: 'Sesión inválida o expirada. Inicia sesión de nuevo.',
    accountBanned: 'Esta cuenta está restringida. Si crees que es un error, contacta con soporte.',
    serverBusy: 'Servidor ocupado, intenta de nuevo.',
    genericError: 'Ocurrió un error inesperado. Inténtalo de nuevo.',
    noInternet: 'Sin conexión a Internet. Revisa tu red.',
    cheatingDetected: 'Se detectó actividad sospechosa. Esta acción ha sido bloqueada.'
  },
  CLIENT_LIMITS: {
    maxGiftAmount: 50000,
    minGiftAmount: 10,
    supportMessageMaxLength: 1000,
    claimCooldownBufferMs: 1000
  }
};

(function () {
  if (!localStorage.getItem(window.CONFIG.DEVICE_KEY_STORAGE_KEY)) {
    const d = 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
      const r = (Math.random() * 16) | 0;
      const v = c === 'x' ? r : (r & 0x3) | 0x8;
      return v.toString(16);
    });
    localStorage.setItem(window.CONFIG.DEVICE_KEY_STORAGE_KEY, d);
  }
})();