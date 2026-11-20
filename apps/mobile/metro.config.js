const path = require('node:path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (moduleName === 'decode-uri-component') {
    return { type: 'sourceFile', filePath: path.join(__dirname, 'src/lib/decodeUriComponent.cjs') };
  }
  return context.resolveRequest(context, moduleName, platform);
};
module.exports = config;
