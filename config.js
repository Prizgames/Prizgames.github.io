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

  // Video (VAST) para "Ver anuncio" - se reproduce con Google IMA SDK
  // Recomendado: usar este VAST tag con IMA SDK (mejor visualización en la plataforma).
  VAST_TAG_URL: 'https://funny-tooth.com/dNm_F/z.dDG/N/vEZJGqUT/SeHmC9lueZ_Usl/kHPDT/c/2/OVTcc/yjN/ziMUthN/zqYL5/NMz/II3CNbwy',

  // Alternativa VAST for Google Ad Manager (también compatible con IMA SDK):
  // VAST_TAG_URL_GAM: 'https://funny-tooth.com/d/mjF.zPdVGqNlv/Z/GZUU/zeUmo9iudZpUblfkdPYT/ci2/OkT/chywNlzkMItkNtzUY_5BNtznIa3jN/yyZps/aRWh1NpndRDK0-xL'

  // Banner (bonus horario) - script de red publicitaria
  BANNER_AD_SRC: '//unfoldedtrade.com/bqX.VvspdWGmlM0/YlWGcm/weZmy9Tu-ZRURl/koPtT/ca2KOrTJcayvO/D/kKtzNBzmYa5dNtz/Ih5hMywn'
};
