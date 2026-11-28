/**
 * Marks low-end phones before first paint: little memory, few cores, or Data Saver on. With
 * `lite` on <html>, the frosted bars become solid and page fades are skipped, because
 * backdrop blur and full-page crossfades are what make scrolling stutter on such phones.
 */
export const LITE_CLASS = "lite";

export const liteBootScript = `(function(){try{var n=navigator,m=n.deviceMemory||8,c=n.hardwareConcurrency||8,s=n.connection&&n.connection.saveData;if(m<=2||(m<=4&&c<=4)||s){document.documentElement.classList.add("${LITE_CLASS}")}}catch(e){}})();`;
