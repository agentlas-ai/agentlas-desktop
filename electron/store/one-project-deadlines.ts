import type { OneProjectDeadlineCheck } from "../../shared/one-project-deadline";

export interface MainOnlyOneProjectDeadlineCheck extends OneProjectDeadlineCheck {
  /** Never returned by renderer or Mobile read projections. */
  relativeDeliverablePath: string;
}
