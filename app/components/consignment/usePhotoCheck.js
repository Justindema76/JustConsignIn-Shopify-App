import { useEffect, useRef, useState } from 'react';
import { checkPhotos, openPhoto } from '../../lib/photoCheck';

const MAX_PHOTOS = 4;

// start -> picked -> reading -> done. Nothing is read until they ask for it. A
// reading that fails goes back to picked and says why, with the photos kept.
export function usePhotoCheck({ onAnswer, onUsed }) {
  const [stage, setStage] = useState('start');
  const [photos, setPhotos] = useState([]);
  const [answer, setAnswer] = useState(null);
  const [error, setError] = useState('');
  const [opening, setOpening] = useState(false);
  const run = useRef(0);
  const answered = useRef([]);
  useEffect(() => () => { run.current += 1; }, []);

  async function read(state) {
    const all = photos;
    const mine = (run.current += 1);
    setError('');
    setStage('reading');
    try {
      const result = await checkPhotos(all, { state });
      if (mine !== run.current) return;
      onUsed?.({ left: result.left, extra: result.extra, cost: result.cost });
      if (!result.answer.isItem) throw new Error('No item found in that photo. Get closer, with just the one thing in the picture. This one didn’t use a credit.');
      setAnswer(result.answer);
      answered.current = all;
      setStage('done');
      onAnswer?.(result.answer, all);
    } catch (problem) {
      if (mine !== run.current) return;
      setError(problem.message);
      setStage('picked');
    }
  }

  async function open(fileList, kept) {
    const files = [...(fileList || [])].slice(0, MAX_PHOTOS - kept.length);
    if (!files.length) return;
    setError('');
    setOpening(true);
    try {
      const opened = await Promise.all(files.map(openPhoto));
      setPhotos([...kept, ...opened]);
      setStage('picked');
    } catch (problem) {
      setError(problem.message);
    } finally {
      setOpening(false);
    }
  }

  function reset() {
    run.current += 1;
    setPhotos([]);
    setAnswer(null);
    setError('');
    setStage('start');
  }

  // Back to the last answer if there is one, or to the start.
  function cancel() {
    if (!answer) return reset();
    setPhotos(answered.current);
    setError('');
    return setStage('done');
  }

  return { stage, photos, answer, error, opening, add: (files) => open(files, photos), fresh: (files) => open(files, []), read, cancel, reset, full: photos.length >= MAX_PHOTOS };
}
