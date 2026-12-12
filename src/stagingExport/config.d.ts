declare module 'virtual:staging-export-config' {
  const config: import('./transport').Configuration;
  export default config;
}
