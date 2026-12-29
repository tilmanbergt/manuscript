/**
 * State and flows of the lasso screen (technical-design-calmer-screens.md §3.5): reads the lasso
 * selection once, offers every action with its result and applies the chosen one. When exactly
 * one action can be chosen, it is preselected.
 */
import {useCallback, useEffect, useState} from 'react';
import {getTextboxActionPreview, performTextboxAction} from '../../actions/textboxEdits';
import {ACTION_ORDER, ACTION_PROGRESS_LABELS, type TextboxActionKind} from '../../domain/textboxActionKinds';
import type {TextboxActionPreview} from '../../domain/textboxEditPlan';
import {userMessage, withBackup} from '../../domain/userMessage';
import type {FrameStatus} from '../../ui/frameStatus';
import {useBusyAction} from '../../ui/useBusyAction';
import {logWarn} from '../../utils/log';

export type ScreenAction = (typeof ACTION_ORDER)[number];

export interface TextboxTools {
  preview: TextboxActionPreview | null;
  loading: boolean;
  busy: boolean;
  applied: boolean;
  action: ScreenAction | null;
  status: FrameStatus | null;
  progress: string | null;
  select: (action: ScreenAction) => void;
  apply: () => void;
}

export function choosableActions(preview: TextboxActionPreview | null): ScreenAction[] {
  if (!preview) {
    return [];
  }
  return ACTION_ORDER.filter(action => !preview.reasons[action] && preview.afterBlocksByAction[action]);
}

export function useTextboxTools(): TextboxTools {
  const [preview, setPreview] = useState<TextboxActionPreview | null>(null);
  const [loading, setLoading] = useState(true);
  const [applied, setApplied] = useState(false);
  const [action, setAction] = useState<ScreenAction | null>(null);
  const {busy, progress, status, setStatus, run: runBusy} = useBusyAction();

  useEffect(() => {
    let active = true;
    getTextboxActionPreview()
      .then(next => {
        if (!active) {
          return;
        }
        setPreview(next);
        const choosable = choosableActions(next);
        setAction(choosable.length === 1 ? choosable[0] : null);
        setStatus(null);
      })
      .catch(error => {
        logWarn('TextboxTools', 'preview failed', error);
        if (active) {
          setStatus({kind: 'error', text: userMessage(error, 'Could not read the lasso selection.')});
        }
      })
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [setStatus]);

  const select = useCallback(
    (next: ScreenAction) => {
      if (!busy && !applied && choosableActions(preview).includes(next)) {
        setAction(next);
      }
    },
    [applied, busy, preview],
  );

  const run = useCallback(
    (kind: TextboxActionKind, onDone: (message: string, backupPath: string | null) => void) =>
      runBusy(ACTION_PROGRESS_LABELS[kind], report => performTextboxAction(kind, {onProgress: update => report(update.message)}), {
        fallback: 'The action could not be applied.',
        log: ['TextboxTools', `action failed ${kind}`],
        onDone: result => onDone(result.message, result.backupPath),
      }),
    [runBusy],
  );

  const apply = useCallback(() => {
    if (!action || busy || applied) {
      return;
    }
    run(action, (message, backupPath) => {
      setApplied(true);
      setStatus({kind: 'notice', text: withBackup(message, backupPath)});
    });
  }, [action, applied, busy, run, setStatus]);

  return {preview, loading, busy, applied, action, status, progress: loading ? 'Reading the lasso selection…' : progress, select, apply};
}
