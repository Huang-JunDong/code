import { MapFile } from '@/constant';

const indexHtml = `
<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta http-equiv="X-UA-Compatible" content="IE=edge" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Code</title>
  </head>
  <body>
    <div id="app"></div>
  </body>
  <script type="module">
    import './main.tsx';
  </script>
</html>
`.trim();

const mainTsx = `
import React from "react";
import { createRoot } from "react-dom/client";
import App from './App.tsx';

const root = createRoot(document.getElementById('app'));
root.render(<App />)
`.trim();

const appTsx = `
import React from 'react';
import { Button, Space } from 'antd';

const App: React.FC = () => (
  <Space wrap>
   
  </Space>
);

export default App;
`.trim();

// antd-style 依赖 esm.sh 的 external 语义（jsdmirror 无法外置 antd/react，会产生多实例），
// 需要可访问 esm.sh 的网络；默认模板未使用该包
// react-dom/client 为子路径 +esm：前缀映射无法追加，需显式映射
const importMap = `
{
  "imports": {
    "react": "https://cdn.jsdmirror.com/npm/react@19.3.1/+esm",
    "react/": "https://cdn.jsdmirror.com/npm/react@19.3.1/",
    "react-dom": "https://cdn.jsdmirror.com/npm/react-dom@19.3.1/+esm",
    "react-dom/client": "https://cdn.jsdmirror.com/npm/react-dom@19.3.1/client/+esm",
    "react-dom/": "https://cdn.jsdmirror.com/npm/react-dom@19.3.1/",
    "antd": "https://cdn.jsdmirror.com/npm/antd@6.7.2/+esm",
    "@ant-design/icons": "https://cdn.jsdmirror.com/npm/@ant-design/icons@6.3.4/+esm",
    "@ant-design/icons/": "https://cdn.jsdmirror.com/npm/@ant-design/icons@6.3.4/",
    "@ant-design/colors": "https://cdn.jsdmirror.com/npm/@ant-design/colors@8.0.1/+esm",
    "@ant-design/fast-color": "https://cdn.jsdmirror.com/npm/@ant-design/fast-color@3.0.1/+esm",
    "@rc-component/mini-decimal": "https://cdn.jsdmirror.com/npm/@rc-component/mini-decimal@1.1.3/+esm",
    "antd-style": "https://esm.sh/antd-style@4.1.0?external=react,react-dom,antd",
    "antd-style/": "https://esm.sh/antd-style@4.1.0/",
    "clsx": "https://cdn.jsdmirror.com/npm/clsx@2.1.1/+esm",
    "dayjs": "https://cdn.jsdmirror.com/npm/dayjs@1.11.23/+esm",
    "dayjs/": "https://cdn.jsdmirror.com/npm/dayjs@1.11.23/",
    "react-is": "https://cdn.jsdmirror.com/npm/react-is@19.3.1/+esm",
    "react-is/": "https://cdn.jsdmirror.com/npm/react-is@19.3.1/"
  }
}`;

const envDts = `
declare module '*.tsx'
declare module '*.css'
`.trim();
export const ReactTemplate = {
  'index.html': indexHtml,
  'main.tsx': mainTsx,
  'App.tsx': appTsx,
  'env.d.ts': envDts,
  [MapFile]: importMap,
};
