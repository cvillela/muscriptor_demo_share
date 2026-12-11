// The plain-JS web components used from React (src/features/explanations).
import type { DetailedHTMLProps, HTMLAttributes } from "react";

type El = DetailedHTMLProps<HTMLAttributes<HTMLElement>, HTMLElement>;

declare module "react" {
  namespace JSX {
    interface IntrinsicElements {
      "model-flow": El & { layers?: string; active?: string };
      "explore-help": El;
    }
  }
}
