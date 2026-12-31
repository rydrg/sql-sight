import type { EnvironmentType } from "../../core/environments/environment";
import { environmentBadge } from "../logic/environmentLabels";

/** DEV, TEST or PROD as text plus colour. */
export function EnvironmentBadge({ type }: { readonly type: EnvironmentType }) {
  const badge = environmentBadge(type);
  return <span className={`badge ${badge.cssClass}`}>{badge.text}</span>;
}
