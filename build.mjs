import * as esbuild from 'esbuild';

// content.js: the extension's content script. page.js: the small part that must run in
// ESPN's own page (the Net sort's request hook, src/main/netSort.js). options.js: the
// options page (options.html).
const options = {
  entryPoints: { content: 'src/content.js', page: 'src/main/netSort.js', options: 'src/options.js' },
  bundle: true,
  format: 'iife',
  target: 'chrome120',
  outdir: 'dist',
  sourcemap: 'inline',
  logLevel: 'info',
};

if (process.argv.includes('--watch')) {
  const ctx = await esbuild.context(options);
  await ctx.watch();
} else {
  await esbuild.build(options);
}
