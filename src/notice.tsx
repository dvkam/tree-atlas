import type { ReactNode } from "react";
import { useAtlasController } from "./interaction-api.ts";
import type { AtlasAction } from "./interaction-api.ts";

export type NoticeAction = { label: string; action: AtlasAction };
const noActions: readonly NoticeAction[] = [];
/**
 * One notice style. `info` explains a state, `recovery` offers a way out of a link the atlas
 * could not follow, `error` reports a failure. The first action (or Try again) is the primary one.
 */
export function Notice({
  title,
  text,
  tone,
  retryAction,
  actions = noActions,
  children,
}: {
  title: ReactNode;
  text: string;
  tone: "info" | "recovery" | "error";
  retryAction?: AtlasAction;
  actions?: readonly NoticeAction[];
  children?: ReactNode;
}) {
  const controller = useAtlasController();
  const buttons = [
    ...(retryAction === undefined ? [] : [{ label: "Try again", action: retryAction }]),
    ...actions,
  ];
  return (
    <div className="notice" data-tone={tone}>
      <h2 tabIndex={-1}>{title}</h2>
      <p>{text}</p>
      {children}
      {buttons.length > 0 && (
        <div className="notice-actions">
          {buttons.map((button, index) => (
            <button
              key={button.label}
              className={index === 0 ? "primary" : undefined}
              onClick={() => {
                void controller.dispatch(button.action, { source: "human" });
              }}
            >
              {button.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function Intro({ count }: { count: number }) {
  return (
    <div className="intro">
      <h1>
        Every city has <em>its own canopy.</em>
      </h1>
      <p className="lede">Public tree records from {count} European inventories.</p>
    </div>
  );
}
