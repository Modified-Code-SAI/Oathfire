// Turning a sound file's bytes into sound the browser can play.

/**
 * Decodes one file. Older browsers answer through the two callbacks and newer ones with a promise as well, so
 * both are listened to; whichever speaks first settles it.
 */
export const decode = (ctx: BaseAudioContext, bytes: ArrayBuffer): Promise<AudioBuffer> =>
  new Promise<AudioBuffer>((resolve, reject) => {
    const result = ctx.decodeAudioData(bytes, resolve, reject);
    if (result && typeof result.then === 'function') result.then(resolve, reject);
  });
