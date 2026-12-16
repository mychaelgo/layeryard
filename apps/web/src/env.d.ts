import "react";

declare module "react" {
  interface CSSProperties {
    "--slots"?: number;
  }
}
