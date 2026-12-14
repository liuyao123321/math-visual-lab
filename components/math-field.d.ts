import type { MathfieldElement } from "mathlive";
import type { HTMLAttributes, RefAttributes } from "react";

declare module "react" {
  namespace JSX {
    interface IntrinsicElements {
      "math-field": HTMLAttributes<MathfieldElement> & RefAttributes<MathfieldElement> & {
        "math-virtual-keyboard-policy": "manual";
        "popover-policy": "off";
        "read-only"?: "";
      };
    }
  }
}
