import "react";

declare module "react" {
  interface CSSProperties {
    "--stage-light"?: string;
    "--stage-dark"?: string;
  }
}
