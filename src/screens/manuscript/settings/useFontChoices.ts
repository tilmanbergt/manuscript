/**
 * The Font section's state (technical-design-fonts-layout.md §3.5): the font lists, read when the
 * section opens; each font checked one after the other ("checking…" until then); choosing a font;
 * Install Andika, which chooses it.
 */
import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {installAndika, isFontMeasurable, loadFontLists, type FontLists} from '../../../actions/fontChoices';
import {ANDIKA_PATH, fontChoices, installMessage, isUsable, type FontChoice} from '../../../domain/fontChoices';
import {userMessage} from '../../../domain/userMessage';
import {logWarn} from '../../../utils/log';

export type FontChoicesState = {
  choices: FontChoice[];
  loading: boolean;
  installing: boolean;
  status: string | null;
  choose: (choice: FontChoice) => void;
  install: () => void;
};

export function useFontChoices(chosen: string, onChoose: (path: string) => void): FontChoicesState {
  const [lists, setLists] = useState<FontLists | null>(null);
  const [measurable, setMeasurable] = useState<Record<string, boolean>>({});
  /** Fonts checked or being checked, so a new list doesn't check them twice. */
  const started = useRef(new Set<string>());
  const [installing, setInstalling] = useState(false);
  const [status, setStatus] = useState<string | null>(null);

  const load = useCallback(
    () =>
      loadFontLists()
        .then(setLists)
        .catch(error => {
          logWarn('FontChoices', 'lists not read', error);
          setStatus(userMessage(error, 'The font folders could not be read.'));
          setLists({userFiles: [], copyFiles: [], noteFonts: []});
        }),
    [],
  );
  useEffect(() => {
    load();
  }, [load]);

  const base = useMemo(
    () =>
      lists
        ? fontChoices({
            userFiles: lists.userFiles.map(file => file.name),
            copyFiles: lists.copyFiles.map(file => file.name),
            noteFonts: lists.noteFonts,
            chosen,
          })
        : [],
    [lists, chosen],
  );

  // One font at a time: loading one can take over a second on the device.
  useEffect(() => {
    if (!lists) {
      return;
    }
    let cancelled = false;
    (async () => {
      for (const choice of base) {
        if (cancelled) {
          return;
        }
        if (!choice.installed || started.current.has(choice.path)) {
          continue;
        }
        started.current.add(choice.path);
        const loads = await isFontMeasurable(choice.path, lists).catch(error => {
          logWarn('FontChoices', 'check failed', choice.path, error);
          return false;
        });
        setMeasurable(current => ({...current, [choice.path]: loads}));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [base, lists]);

  const choices = useMemo(
    () => base.map(choice => ({...choice, measurable: measurable[choice.path] ?? null})),
    [base, measurable],
  );

  const choose = useCallback(
    (choice: FontChoice) => {
      if (isUsable(choice)) {
        onChoose(choice.path);
        setStatus(null);
      }
    },
    [onChoose],
  );

  const install = useCallback(() => {
    setInstalling(true);
    setStatus('Installing Andika…');
    installAndika()
      .then(async outcome => {
        if (outcome === 'copied' || outcome === 'same') {
          onChoose(ANDIKA_PATH);
        }
        started.current.delete(ANDIKA_PATH);
        setMeasurable(current => {
          const next = {...current};
          delete next[ANDIKA_PATH];
          return next;
        });
        await load();
        setStatus(installMessage(outcome));
      })
      .catch(error => {
        logWarn('FontChoices', 'install failed', error);
        setStatus(userMessage(error, 'Andika could not be installed. Nothing was changed.'));
      })
      .finally(() => setInstalling(false));
  }, [load, onChoose]);

  return {choices, loading: lists === null, installing, status, choose, install};
}
