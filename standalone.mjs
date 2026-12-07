/**
 * Budowa do jednego pliku (`npm run build`): skrypt i style trafiają do środka `index.html`,
 * a wynik nazywa się `Kolonia-Logiki.html`. Taki plik otwiera się dwuklikiem (adres `file://`),
 * bez serwera i internetu.
 */
export function standalone() {
  return {
    name: 'kolonia-standalone',
    apply: 'build',
    enforce: 'post',
    generateBundle(_options, bundle) {
      const html = bundle['index.html'];
      if (!html || html.type !== 'asset') return;
      let page = String(html.source);
      for (const [name, file] of Object.entries(bundle)) {
        if (file.type === 'chunk' && file.isEntry) {
          // `</script` w kodzie zamknąłby znacznik przedwcześnie.
          const code = file.code.replace(/<\/script/gi, '<\\/script');
          const tag = new RegExp(`<script[^>]*src="[^"]*${escape(name)}"[^>]*></script>`);
          page = page.replace(tag, () => '').replace('</body>', () => `<script type="module">${code}</script>\n</body>`);
          delete bundle[name];
        } else if (file.type === 'asset' && name.endsWith('.css')) {
          const tag = new RegExp(`<link[^>]*href="[^"]*${escape(name)}"[^>]*>`);
          page = page.replace(tag, () => `<style>${String(file.source)}</style>`);
          delete bundle[name];
        }
      }
      delete bundle['index.html'];
      this.emitFile({ type: 'asset', fileName: 'Kolonia-Logiki.html', source: page });
    },
  };
}

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
