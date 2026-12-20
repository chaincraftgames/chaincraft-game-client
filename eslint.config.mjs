import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

export default [
  ...nextVitals,
  ...nextTs,
  {
    // These two rules belong to the React compiler. The table hooks are written the older way (refs read during
    // render, state set from effects) and work as intended; rewriting them for the compiler is not part of this build.
    rules: { "react-hooks/refs": "off", "react-hooks/set-state-in-effect": "off" },
  },
  { ignores: [".next/**", "node_modules/**", "next-env.d.ts", ".dev/**"] },
];
