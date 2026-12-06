// Node 复现：volar 对 .vue 文件的语义诊断（2304 未定义变量）
const { createRequire } = require('module');
const req = createRequire(process.cwd() + '/package.json');

(async () => {
  const ts = require('typescript');
  const volarLS = req(req.resolve('@volar/language-service', { paths: [req.resolve('@vue/language-service/package.json')] }));
  const { createLanguage, createUriMap, createLanguageService } = volarLS;
  const volarTs = req(req.resolve('@volar/typescript', { paths: [req.resolve('@volar/monaco/package.json')] }));
  const { createVueLanguagePlugin, getDefaultCompilerOptions } = req('@vue/language-core');
  const { createVueLanguageServicePlugins } = req('@vue/language-service');
  const tsPluginMod = req('volar-service-typescript');
  const createTsPlugin = tsPluginMod.create;
  const URI = req('vscode-uri').URI;

  const compilerOptions = { ...ts.getDefaultCompilerOptions(), allowJs: true, jsx: ts.JsxEmit.Preserve, strict: false, noImplicitAny: false };
  const vueOptions = getDefaultCompilerOptions(3);
  const asFileName = (uri) => uri.replace(/^file:\/\//, '');

  const sys = volarTs.createSys(ts.sys, { workspaceFolders: [URI.file('/')] }, () => '/');

  const language = createLanguage(
    [
      createVueLanguagePlugin(ts, compilerOptions, vueOptions, asFileName),
      { getLanguageId: (uri) => (uri.endsWith('.vue') ? 'vue' : undefined) },
    ],
    createUriMap(false),
    () => {}
  );

  const code = '<template><div/></template>\n<script setup lang="ts">\nconst x = undefinedVariable123\n</script>';
  language.scripts.set('file:///Probe.vue', {
    getText: (s, e) => code.substring(s, e ?? code.length),
    getLength: () => code.length,
    getChangeRange: () => undefined,
  });

  const project = {
    typescript: {
      configFileName: undefined,
      sys,
      uriConverter: { asUri: (s) => URI.file(s), asFileName: (u) => u.fsPath },
      ...volarTs.createLanguageServiceHost(ts, sys, language, (s) => URI.file(s), {
        getCurrentDirectory: () => '/',
        getScriptFileNames: () => ['/Probe.vue'],
        getProjectVersion: () => '1',
        getCompilationSettings: () => compilerOptions,
      }),
    },
  };

  const service = createLanguageService(
    language,
    [...createVueLanguageServicePlugins(ts), ...createTsPlugin(ts)],
    { workspaceFolders: [URI.file('/')] },
    project
  );

  const diags = await service.getDiagnostics(URI.file('/Probe.vue'), undefined, {
    isCancellationRequested: false,
    onCancellationRequested: () => ({ dispose() {} }),
  });
  console.log('diagnostics count:', diags?.length ?? 0);
  for (const d of diags ?? []) console.log('-', d.code, d.message.slice(0, 80));
})().catch((e) => {
  console.error('DIAG-FAIL:', e.message);
  process.exit(1);
});
