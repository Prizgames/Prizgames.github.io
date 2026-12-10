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

  // Etiqueta VAST de Google Ad Manager, probada con Google IMA.
  VAST_TAG_URL: 'https://funny-tooth.com/d/mfFkz/d.GPN-vhZgGjUg/pegml9Ou_Z/UslLkdPHT/cN2oOyTgc_yUNhzjMJtKNEzQYv5/N/zJIa3YNAy/ZuszaQWt1JpfdGDD0yxD',

  // Banner (bonus horario) - script de red publicitaria
  BANNER_AD_SRC: '//unfoldedtrade.com/bqX.VvspdWGmlM0/YlWGcm/weZmy9Tu-ZRURl/koPtT/ca2KOrTJcayvO/D/kKtzNBzmYa5dNtz/Ih5hMywn',

  // Links públicos de los acortadores; no coloques API keys en este archivo.
  SHORTENER_TASK_LINKS: {
    facil: 'https://cuty.io/facil25',
    medio: 'https://cuty.io/Alias25',
    dificil: 'https://cuty.io/dificil115'
  }
};
