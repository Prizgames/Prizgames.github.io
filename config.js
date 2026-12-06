/**
 * Configuración de PrizGames
 * --------------------------
 * Pega aquí la URL de tu Web App de Google Apps Script (la que termina en /exec).
 * Esta configuración se carga antes de app.js para que index.html funcione
 * sin necesidad de estar dentro de Apps Script.
 */
window.PRIZGAMES_CONFIG = {
  // URL de tu Web App de Google Apps Script (/exec)
  API_URL: 'https://script.google.com/macros/s/AKfycbzjYd00xSsKz29yvE6dYwFIybLLOH_JDXAOmB0L34zoDEb89bqoQn-IzkXIZ3HiFt-c/exec',

  // Debe ser la URL VAST de video/XML entregada por tu proveedor y compatible con Google IMA.
  // No uses aquí el script JavaScript del banner.
  VAST_TAG_URL: 'https://funny-tooth.com/d/mfFkz/d.GPN-vhZgGjUg/pegml9Ou_Z/UslLkdPHT/cN2oOyTgc_yUNhzjMJtKNEzQYv5/N/zJIa3YNAy/ZuszaQWt1JpfdGDD0yxD',

  // Alternativa VAST para Google Ad Manager. Para usarla, cópiala en VAST_TAG_URL.
  VAST_TAG_URL_GAM: 'https://funny-tooth.com/dpmRFhzwd.GzNdvwZSGTU_/JeNmC9zuzZbUalJkTP/TQcV2UO/T/cpyANgzhMStyNGzgYk5_N/z/IB3/NAwW',

  // Banner (bonus horario) - script de red publicitaria
  BANNER_AD_SRC: '//unfoldedtrade.com/bqX.VvspdWGmlM0/YlWGcm/weZmy9Tu-ZRURl/koPtT/ca2KOrTJcayvO/D/kKtzNBzmYa5dNtz/Ih5hMywn'
};
