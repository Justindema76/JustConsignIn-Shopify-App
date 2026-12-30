import { useEffect, useRef, useState } from 'react';
import { changeSavedCheck, checkPhotos, openPhoto, readyToRead, savedPhoto } from '../../lib/photoCheck';

const MAX_PHOTOS = 4;
const NONE = { photos: [], details: '', savedId: '', state: 'used' };

// start -> picked -> reading -> done. Nothing is read until they ask for it. A
// reading that fails goes back to where they were and says why, with the
// photos kept. Every finished check is saved; opening a saved one costs nothing.
export function usePhotoCheck({ onAnswer, onUsed }) {
  const [stage, setStage] = useState('start');
  const [photos, setPhotos] = useState([]);
  const [details, setDetails] = useState('');
  const [answer, setAnswer] = useState(null);
  const [error, setError] = useState('');
  const [opening, setOpening] = useState(false);
  const [kept, setKept] = useState('');
  const run = useRef(0);
  // What the answer on the screen was made from.
  const answered = useRef(NONE);
  // The saved check a new reading would replace, if it's the same item.
  const savedId = useRef('');
  useEffect(() => () => { run.current += 1; }, []);

  async function keepPhotos(id, all, title, mine) {
    const show = (value) => { if (mine === run.current) setKept(value); };
    if (!id) return show('failed');
    show('saving');
    try {
      await changeSavedCheck(id, { photos: await Promise.all(all.map((photo) => savedPhoto(photo, title))) });
      return show('saved');
    } catch {
      return show('no-photos');
    }
  }

  async function read(state) {
    const all = photos;
    const from = stage;
    const mine = (run.current += 1);
    setError('');
    setStage('reading');
    try {
      await Promise.all(all.map(readyToRead));
      const result = await checkPhotos(all, { state, details, saved: savedId.current });
      if (mine !== run.current) return;
      onUsed?.({ left: result.left, extra: result.extra, cost: result.cost });
      if (!result.answer.isItem) throw new Error('No item found in that photo. Get closer, with just the one thing in the picture. This one didn’t use a credit.');
      setAnswer(result.answer);
      savedId.current = result.savedId || '';
      answered.current = { photos: all, details, savedId: savedId.current, state };
      setStage('done');
      onAnswer?.(result.answer, all);
      keepPhotos(result.savedId, all, result.answer.item.description, mine);
    } catch (problem) {
      if (mine !== run.current) return;
      setError(problem.message);
      setStage(from === 'done' ? 'done' : 'picked');
    }
  }

  async function open(fileList, already) {
    const files = [...(fileList || [])].slice(0, MAX_PHOTOS - already.length);
    if (!files.length) return;
    setError('');
    setOpening(true);
    try {
      const opened = await Promise.all(files.map(openPhoto));
      if (!already.length) {
        savedId.current = '';
        setDetails('');
      }
      setPhotos([...already, ...opened]);
      setStage('picked');
    } catch (problem) {
      setError(problem.message);
    } finally {
      setOpening(false);
    }
  }

  function openSaved(check) {
    run.current += 1;
    const saved = check.photos.map((photo) => ({ url: photo.url, saved: Promise.resolve(photo) }));
    answered.current = { photos: saved, details: check.details, savedId: check.id, state: check.state };
    savedId.current = check.id;
    setPhotos(saved);
    setDetails(check.details);
    setAnswer(check.answer);
    setError('');
    setKept('');
    setStage('done');
    onAnswer?.(check.answer, saved);
  }

  function reset() {
    run.current += 1;
    answered.current = NONE;
    savedId.current = '';
    setPhotos([]);
    setDetails('');
    setAnswer(null);
    setError('');
    setKept('');
    setStage('start');
  }

  // Back to the last answer if there is one, or to the start.
  function cancel() {
    if (!answer) return reset();
    setPhotos(answered.current.photos);
    setDetails(answered.current.details);
    savedId.current = answered.current.savedId;
    setError('');
    return setStage('done');
  }

  // Not worth making them wait for, or stopping for.
  function setAsking(asking) {
    if (savedId.current) changeSavedCheck(savedId.current, { asking }).catch(() => {});
  }

  return {
    stage, photos, answer, error, opening, details, setDetails, kept, state: answered.current.state,
    detailsChanged: details.trim() !== answered.current.details.trim(),
    add: (files) => open(files, photos), fresh: (files) => open(files, []), read, cancel, reset, openSaved, setAsking,
    full: photos.length >= MAX_PHOTOS,
  };
}
