// Isolated-world API. No page messaging, history or storage of question content.
const questionState = (() => {
  let value=null;
  const subscribers=new Set();
  return Object.freeze({
    current:()=>value && structuredClone(value),
    subscribe(fn) { subscribers.add(fn); return ()=>subscribers.delete(fn); },
    replace(question) {
      value=question;
      for (const fn of subscribers) fn(value && structuredClone(value));
    },
    async recognizeImage(image) {
      return {ref:image.ref,status:"unavailable",text:null};
    }
  });
})();
