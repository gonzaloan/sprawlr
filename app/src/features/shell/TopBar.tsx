import { useRef, type ReactNode } from "react";
import type { Index } from "../../domain";
import { LINKS, useBackend } from "../../platform";
import { Icon } from "../../ui/Icon";
import { Wordmark } from "../../ui/Wordmark";
import { Find } from "../navigation/Find";
import { Menu } from "./Menu";

interface Props {
  ix: Index;
  /** "Demo account", "Last scan, 27/11/2026 21:40"… */
  source: string;
  sourceTitle?: string;
  /** Scan, refresh, open a snapshot, back to the demo. */
  scan: ReactNode;
  /** The demo account is on screen: offer to map a real one. */
  demo: boolean;
  /** This build can scan an account (the desktop app). */
  canScan: boolean;
  canBack: boolean;
  canForward: boolean;
  onBack: () => void;
  onForward: () => void;
  onFind: (id: string) => void;
  /** Whether a resource has a tile on the diagram shown: Find says so of those that don't. */
  drawn: (id: string) => boolean;
  envs: string[];
  env: string | null;
  onEnv: (e: string | null) => void;
  attention: number;
  attentionOn: boolean;
  onAttention: () => void;
  /** Documentation, and code where it is offered. */
  exports: ReactNode;
  /** A design is on screen: what reads the account (Find, environments, attention, Export) steps aside. */
  designing: boolean;
}

export function TopBar(p: Props) {
  const {
    ix,
    source,
    sourceTitle,
    scan,
    demo,
    canScan,
    canBack,
    canForward,
    onBack,
    onForward,
    onFind,
    drawn,
    envs,
    env,
    onEnv,
    attention,
    attentionOn,
    onAttention,
    exports,
    designing,
  } = p;
  const backend = useBackend();
  const account = useRef<HTMLDetailsElement>(null);
  return (
    <header className="top">
      <Menu
        handle={account}
        className="acct"
        label={
          <>
            <Wordmark />
            <span className="acct__source" title={sourceTitle}>{source}</span>
          </>
        }
      >
        {scan}
      </Menu>

      {/* A browser has its own Back and Forward; the desktop app's window doesn't. */}
      {backend.can.historyKeys && (
        <div className="top__history">
          <button
            className="iconbtn"
            aria-label="Back"
            title="Back (⌘[)"
            disabled={!canBack}
            onClick={onBack}
          >
            <Icon name="back" />
          </button>
          <button
            className="iconbtn"
            aria-label="Forward"
            title="Forward (⌘])"
            disabled={!canForward}
            onClick={onForward}
          >
            <Icon name="forward" />
          </button>
        </div>
      )}

      <div className="top__find">
        {!designing && <Find ix={ix} env={env} drawn={drawn} onPick={onFind} />}
      </div>

      {!designing && envs.length > 0 && (
        <div
          className="seg"
          role="radiogroup"
          aria-label="Environment"
          title="From Environment tags, stack names and resource names"
        >
          {/* Every environment at once isn't a choice: it doubles the diagram. It shows only when Find or a link needs it. */}
          {(env === null ? [null, ...envs] : envs).map((e) => (
            <button
              key={e ?? "all"}
              role="radio"
              aria-checked={env === e}
              className={env === e ? "is-on" : undefined}
              onClick={() => onEnv(e)}
            >
              {e ?? "All"}
            </button>
          ))}
        </div>
      )}

      <div className="top__end">
        {demo &&
          (canScan ? (
            <button
              className="btn btn--small top__get"
              onClick={() => account.current && (account.current.open = true)}
            >
              Scan your account
            </button>
          ) : (
            <a
              className="btn btn--small top__get"
              href={LINKS.releases}
              target="_blank"
              rel="noreferrer"
            >
              <span className="top__long">Map your own account</span>
              <span className="top__short" aria-hidden="true">
                Your account
              </span>
            </a>
          ))}
        {!designing && (
          <>
            <button
              className={`btn btn--small top__attention${attentionOn ? " is-on" : ""}`}
              aria-pressed={attentionOn}
              onClick={onAttention}
            >
              <span className="top__long">What needs attention</span>
              <span className="top__short" aria-hidden="true">
                Attention
              </span>
              {attention > 0 && (
                <span className="count" title={`${attention} to act on now`}>
                  {attention}
                  <span className="sr-only"> to act on now</span>
                </span>
              )}
            </button>
            <Menu className="exports" align="right" label="Export">
              {exports}
            </Menu>
          </>
        )}
      </div>
    </header>
  );
}
