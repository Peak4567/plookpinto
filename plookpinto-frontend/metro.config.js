const { getDefaultConfig } = require("expo/metro-config");

const config = getDefaultConfig(__dirname);

// Limit concurrent workers to reduce I/O contention on Windows / external HDDs
config.maxWorkers = 2;

const extraBlockList = [
  /^(?:android[\\/]build|android[\\/]app[\\/]\.cxx|android[\\/]\.kotlin|\.idea)(?:[\\/]|$)/,
  /[\\/]node_modules[\\/][^\\/]+[\\/]android[\\/]build(?:[\\/]|$)/,
];

const existingBlockList = config.resolver?.blockList;
config.resolver = {
  ...config.resolver,
  blockList: Array.isArray(existingBlockList)
    ? [...existingBlockList, ...extraBlockList]
    : existingBlockList
      ? [existingBlockList, ...extraBlockList]
      : extraBlockList,
};

module.exports = config;