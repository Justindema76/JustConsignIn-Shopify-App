import { useEffect, useRef, useState } from 'react';
import { checkPhotos, openPhoto } from '../../lib/photoCheck';

const MAX_PHOTOS = 4;

// start -> reading -> done. A reading that fails goes back a step and says
// why, with the photos kept so it can be tried again.
export function usePhotoCheck({ onAnswer, onUsed }) {
  const [stage, setStage] = useState('start');
  const [photos, setPhotos] = useState([]);
  const [answer, setAnswer] = useState(null);
  const [error, setError] = useState('');
  const run = useRef(0);
  useEffect(() => () => { run.current += 1; }, []);

  async function read(all) {
    const mine = (run.current += 1);
    setError('');
    setStage('reading');
    try {
      const result = await checkPhotos(all);
      if (mine !== run.current) return;
      onUsed?.({ left: result.left, extra: result.extra });
      if (!result.answer.isItem) throw new Error('No item found in that photo. Get closer, with just the one thing in the picture.');
      setAnswer(result.answer);
      setStage('done');
      onAnswer?.(result.answer, all);
    } catch (problem) {
      if (mine !== run.current) return;
      setError(problem.message);
      setStage(answer ? 'done' : 'start');
    }
  }

  async function open(fileList, kept) {
    const files = [...(fileList || [])].slice(0, MAX_PHOTOS - kept.length);
    if (!files.length) return;
    setError('');
    try {
      const opened = await Promise.all(files.map(openPhoto));
      const all = [...kept, ...opened];
      setPhotos(all);
      await read(all);
    } catch (problem) {
      setError(problem.message);
    }
  }

  function reset() {
    run.current += 1;
    setPhotos([]);
    setAnswer(null);
    setError('');
    setStage('start');
  }

  return { stage, photos, answer, error, add: (files) => open(files, photos), fresh: (files) => open(files, []), reset, retry: () => read(photos), full: photos.length >= MAX_PHOTOS };
}
