import { useEffect, useRef, useState } from 'react';
import { validateDocument, type OpenChartDocument } from '@openchart/ir';

import {
  deleteRecovery,
  holdRecovery,
  listRecoveries,
  recoveryAvailable,
  saveRecovery,
  type RecoveryRecord,
} from './recovery-store.js';

const SNAPSHOT_DELAY_MS = 1000;

/** Keeps a local copy of unsaved work until it is saved, discarded, or recovered after a crash. */
export function useRecoverySnapshot(
  id: string,
  document: OpenChartDocument,
  dirty: boolean,
  onUnavailable: (message: string) => void,
): void {
  const latest = useRef({ document, dirty, onUnavailable });
  latest.current = { document, dirty, onUnavailable };
  const timer = useRef<number | undefined>(undefined);
  const reported = useRef(false);

  useEffect(() => {
    if (!recoveryAvailable()) return;
    const release = holdRecovery(id);
    return () => {
      window.clearTimeout(timer.current);
      timer.current = undefined;
      release();
      void deleteRecovery(id).catch(() => undefined);
    };
  }, [id]);

  useEffect(() => {
    if (!recoveryAvailable()) return;
    if (!dirty) {
      window.clearTimeout(timer.current);
      timer.current = undefined;
      void deleteRecovery(id).catch(() => undefined);
      return;
    }
    // A pending snapshot always writes the newest document, so steady editing cannot postpone it.
    timer.current ??= window.setTimeout(() => {
      timer.current = undefined;
      if (!latest.current.dirty) return;
      saveRecovery(id, latest.current.document).catch((error: unknown) => {
        if (reported.current) return;
        reported.current = true;
        latest.current.onUnavailable(
          `Crash recovery is off. Save often. ${error instanceof Error ? error.message : String(error)}`,
        );
      });
    }, SNAPSHOT_DELAY_MS);
  }, [dirty, document, id]);
}

export function RecoveryNotice({ onRestore }: {
  /** Resolves to false when the current document was kept instead. */
  readonly onRestore: (document: OpenChartDocument, recoveryId: string) => Promise<boolean>;
}) {
  const [records, setRecords] = useState<readonly RecoveryRecord[]>([]);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!recoveryAvailable()) return;
    let cancelled = false;
    listRecoveries().then((found) => {
      if (!cancelled) setRecords(found);
    }).catch(() => undefined);
    return () => { cancelled = true; };
  }, []);

  const forget = (id: string): void => setRecords((current) => current.filter((record) => record.id !== id));
  const restore = async (record: RecoveryRecord): Promise<void> => {
    const validation = validateDocument(record.document);
    if (!validation.ok) {
      setError(`This recovered diagram cannot be opened: ${validation.diagnostics[0]?.message ?? 'invalid document'}`);
      return;
    }
    try {
      if (await onRestore(validation.document, record.id)) forget(record.id);
    } catch (reason: unknown) {
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  };

  if (records.length === 0) return null;
  return (
    <section className="oc-recovery" aria-label="Recovered diagrams">
      <strong>Unsaved work was recovered</strong>
      <ul>
        {records.map((record) => (
          <li key={record.id}>
            <span>
              {record.document.title}
              <small>{new Date(record.savedAt).toLocaleString()}</small>
            </span>
            <button type="button" className="is-primary" onClick={() => void restore(record)}>Restore</button>
            <button type="button" onClick={() => {
              void deleteRecovery(record.id)
                .then(() => forget(record.id))
                .catch((reason: unknown) => setError(String(reason)));
            }}>Discard</button>
          </li>
        ))}
      </ul>
      {error.length > 0 ? <p role="alert">{error}</p> : null}
    </section>
  );
}
