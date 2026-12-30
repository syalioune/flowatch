// SPDX-License-Identifier: Apache-2.0
import type React from "react";

/**
 * REST endpoint caption in a panel header (Story 41.1). "Show endpoints" hides
 * the inner span only, so the header buttons keep their position.
 */
export const EndpointCaption = ({ children }: { children: React.ReactNode }) => (
  <span className="mono mute endpoint-caption">
    <span className="endpoint-caption-text">{children}</span>
  </span>
);
