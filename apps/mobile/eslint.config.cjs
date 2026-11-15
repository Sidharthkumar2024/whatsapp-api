const expo = require("eslint-config-expo/flat");

module.exports = [
  { ignores: [".expo/**", "dist/**", "android/**", "ios/**"] },
  ...expo,
  {
    rules: {
      "react-hooks/exhaustive-deps": "warn",
    },
  },
];
