import { ConfigType, OptionsType, ItemType, LiType, AttrsType, MenuPosition } from './type';
import {
  preventDefault,
  layoutMenuPositionEffect,
  filterAttrs,
  handleStyle,
  getValue,
  LayoutMenuDirection,
} from './utils';

export const activeClass = 'codeplayer-active-menu-item';

// 兼容 chrome e.path 失效
function composedPath(e: any) {
  // 存在则直接return
  if (e.path) {
    return e.path;
  }
  // 不存在则遍历target节点
  let target = e.target;
  e.path = [];
  while (target.parentNode !== null) {
    e.path.push(target);
    target = target.parentNode;
  }
  // 最后补上document和window
  e.path.push(document, window);
  return e.path;
}

export default class RightMenu {
  private menu: HTMLElement | null = null;
  private config: ConfigType;
  private eventList: Array<[Window | Document, string, LiType['callback']]> = [];
  private menuStyle = {
    'min-width': '',
    'max-width': '',
  };
  private domElement: Element | null = null;
  private boundHandler: ((e: Event) => void) | null = null;

  constructor(el: ConfigType, options: OptionsType) {
    const config = (this.config = typeof el === 'string' ? { el } : el);
    // 设置主题
    config.theme = config.theme || 'mac';
    // 如果用户输入的主题名称里包含了 'theme-' 则删除
    if (config.theme.indexOf('theme-') === 0) {
      config.theme = config.theme.slice(6);
    }
    // 设置菜单最大/最小宽度
    if (config.minWidth) {
      this.menuStyle['min-width'] = getValue(config.minWidth);
    }
    if (config.maxWidth) {
      this.menuStyle['max-width'] = getValue(config.maxWidth);
    }
    // 获取dom并绑定事件
    this.domElement = typeof config.el === 'string' ? document.querySelector(config.el) : config.el;
    this.boundHandler = (e) => {
      const res = typeof options === 'function' ? options(e, config) : options;
      this.init(e as MouseEvent, res);
    };
    this.domElement?.addEventListener(config.mode || 'contextmenu', this.boundHandler);
  }

  /**
   * 销毁整个菜单实例，移除所有事件监听
   */
  destroy(): void {
    this.destroyMenu();
    if (this.domElement && this.boundHandler) {
      this.domElement.removeEventListener(this.config.mode || 'contextmenu', this.boundHandler);
    }
    this.domElement = null;
    this.boundHandler = null;
  }

  /**
   * 组件初始化
   * @param e 鼠标事件参数
   * @param thenable 菜单列表
   * @returns { Promise<void> }
   */
  async init(e: MouseEvent, thenable: ItemType[] | Promise<ItemType[]>): Promise<void> {
    // 触发生命周期
    this.config.beforeInit?.call(this);

    // 开始就要阻止本身的默认事件
    preventDefault(e);

    // 点击模式：菜单已经打开时再点一次触发元素 = 收起
    if (this.config.mode === 'click' && this.menu) {
      this.destroyMenu();
      return;
    }

    // 键盘触发（回车 / 空格派发的合成 click 没有坐标）时，以触发元素定位：左对齐、贴在其下沿
    const trigger = this.domElement as HTMLElement | null;
    let base: MenuPosition = e;
    if (!e.clientX && !e.clientY && trigger) {
      const rect = trigger.getBoundingClientRect();
      base = { x: rect.left, y: rect.bottom + 4 };
    }

    // 先移除之前的菜单
    this.destroyMenu();

    // 创建菜单骨架
    this.initSkeleton(base);

    // // 统计异步创建前, 有没有点击事件
    let flag = false;
    const countClick = () => (flag = true);
    document.addEventListener('mousedown', countClick);
    // 异步获取到菜单配置项 options
    const options = await Promise.resolve(thenable);
    // 清除异步前创建的事件
    document.removeEventListener('mousedown', countClick);
    // // 如果异步前有点击次数, 则打断逻辑, 不创建菜单
    if (flag) return;

    // 再次移除骨架屏
    this.destroyMenu();

    // 开始创建菜单栏
    this.menu = this.renderMenu(options);
    // 渲染菜单栏
    this.initMenu(base, this.menu);

    // 触发生命周期
    this.config.afterInit?.call(this);
  }

  /**
   * 初始化菜单栏
   * @param { Event } e 事件参数
   * @param menu { HTMLElement } 菜单标签
   * @returns { void }
   */
  initMenu(e: MenuPosition, menu: HTMLElement): void {
    // 添加到页面上
    document.body.appendChild(menu);
    // 计算一级菜单栏的位置
    layoutMenuPositionEffect(e, menu, LayoutMenuDirection.Right);

    // 防止菜单组件里点出系统菜单
    menu.addEventListener('contextmenu', preventDefault);
    // 窗口 blur 时销毁菜单栏
    this.addEvent(window, 'blur', this.destroyMenu.bind(this));
    // 窗口 resize 时销毁菜单栏
    this.addEvent(window, 'resize', this.destroyMenu.bind(this));
    // 按 Esc 收起
    this.addEvent(document, 'keydown', (event: Event) => {
      if ((event as KeyboardEvent).key === 'Escape') this.destroyMenu();
    });
    // 页面点击时销毁菜单栏
    this.addEvent(document, 'mousedown', (e: any) => {
      const path = e.path || composedPath(e) || [];
      const hasMenu = path?.some((node: HTMLDivElement) => node === menu);
      // 点击模式下，按在触发元素上不算"点到了菜单外面"：随后的 click 事件负责收起，
      // 否则这里先收起、click 再重新打开，菜单永远关不掉
      const onTrigger =
        this.config.mode === 'click' && path?.some((node: unknown) => node === this.domElement);
      if (!hasMenu && !onTrigger) this.destroyMenu();
    });
  }

  /**
   * 创建菜单骨架
   * @param e 鼠标点击事件
   */
  initSkeleton(e: MenuPosition): void {
    // 创建 dom 元素
    const children = new Array(3).fill(null).map(() => {
      return this.createDom('li', { class: 'skeleton' });
    });
    const skeleton = this.createDom(
      'ul',
      {
        class: `codeplayer-right-menu-list codeplayer-theme-${this.config.theme}`,
        style: this.menuStyle,
      },
      children
    );
    // 初始化菜单骨架
    this.initMenu(e, skeleton);
  }

  /**
   * 销毁菜单栏/骨架屏
   * @returns { void }
   */
  destroyMenu(): void {
    const menuList = document.querySelectorAll('.codeplayer-right-menu-list');
    // 清除所有菜单栏, 有多少清多少
    menuList.forEach((item) => {
      item.parentNode?.removeChild(item);
    });
    // 移除所有事件
    this.removeEvent();
    this.menu = null;
  }

  /**
   * 添加事件
   * @param { Window | Document } target 目标事件源
   * @param { string } eventName 事件名称
   * @param { Function } callback 事件回调
   * @returns { void }
   */
  addEvent(target: Window | Document, eventName: string, callback: LiType['callback']): void {
    target.addEventListener(eventName, callback);
    this.eventList.push([target, eventName, callback]);
  }

  /**
   * 移除所有事件
   * @returns { void }
   */
  removeEvent(): void {
    while (this.eventList.length) {
      const [target, eventName, callback] = this.eventList.shift()!;
      target.removeEventListener(eventName, callback);
    }
  }

  /**
   * 渲染菜单栏
   * @param { object[] } options
   * @returns { HTMLElement }
   */
  renderMenu(options: ItemType[]): HTMLElement {
    const children = options.map((item) => {
      switch (item.type) {
        case 'hr':
          return this.createHr(item);
        case 'li':
          return this.createLi(item);
        case 'ul':
          return this.createUl(item);
        default:
          throw new Error('未知的 type 类型 => ' + item['type']);
      }
    });
    return this.createDom(
      'ul',
      {
        class: `codeplayer-right-menu-list codeplayer-theme-${this.config.theme}`,
        style: this.menuStyle,
      },
      children
    );
  }

  /**
   * 渲染dom
   * @param { String } [ tagName = 'ul' ] 元素名称
   * @param { Object } [ attrs = {} ] 元素属性对象
   * @param { Array } [ children = [] ] 子元素集合
   * @returns { HTMLElement }
   */
  createDom(
    tagName = 'ul',
    attrs: AttrsType = {},
    children: Array<HTMLElement | string> = []
  ): HTMLElement {
    const dom = document.createElement(tagName);
    // 循环添加属性
    (Object.keys(attrs) as (keyof AttrsType)[]).forEach((key) => {
      const value = attrs[key];
      if (!value) return;
      let res = '';
      switch (key) {
        case 'style':
          res = handleStyle(value);
          break;
        case 'class':
          res = value as string;
          break;
      }
      dom.setAttribute(key, res);
    });
    // append所有子元素
    children.forEach((child) => {
      if (typeof child === 'string') {
        // 使用 textContent 避免 XSS 风险
        const textNode = document.createTextNode(child);
        dom.appendChild(textNode);
      } else if (child.nodeType === 1) {
        dom.appendChild(child);
      }
    });
    return dom;
  }

  createHr<T extends ItemType & { type: 'hr' }>(opt: T): HTMLElement {
    const attrs = { class: 'menu-hr' };
    return this.createDom('li', filterAttrs(opt, attrs));
  }

  createLi<T extends ItemType & { type: 'li' | 'ul' }>(opt: T): HTMLElement {
    const span = this.createDom('p', {}, [String(opt.text)]);
    const attrs = {
      class: [opt.disabled ? 'menu-disabled' : '', opt.type === 'ul' ? 'menu-ul' : ''].join(' '),
    };
    const li = this.createDom(
      'li',
      filterAttrs(opt, attrs),
      opt.hint
        ? [span, this.createDom('span', { class: 'menu-item-hint' }, [String(opt.hint)])]
        : [span]
    );
    if (opt.type === 'li' && opt.arrow) {
      if (li.classList.contains(activeClass)) {
        li.classList.add('arrow-active-item');
      } else {
        li.classList.remove('arrow-active-item');
      }
      li.classList.add('codeplayer-not-active-menu-item');
    }
    if (!opt.disabled && opt.type === 'li' && opt.callback) {
      li.addEventListener('mousedown', (e) => {
        // 回调返回 false 表示这次操作被拒绝（如"代码区和预览区不能同时关掉"）：勾选状态保持不变
        if (opt.callback(e) === false) return;
        if (opt.uniqueActive) {
          const parent = li.parentElement;
          const item = parent?.querySelector('.' + activeClass);
          item?.classList.remove(activeClass);
          li.classList.add(activeClass);
        } else {
          if (li.classList.contains(activeClass)) {
            li.classList.remove(activeClass);
          } else {
            li.classList.add(activeClass);
          }
        }
        if (opt.arrow) {
          if (li.classList.contains(activeClass)) {
            li.classList.add('arrow-active-item');
          } else {
            li.classList.remove('arrow-active-item');
          }
        }
        if (opt.close) {
          this.destroyMenu();
        }
      });
    }
    return li;
  }

  createUl<T extends ItemType & { type: 'ul' }>(opt: T): HTMLElement {
    const li = this.createLi(opt);
    // 添加二级菜单
    if (opt.children && opt.children.length) {
      const ul = this.renderMenu(opt.children);
      li.addEventListener('mouseenter', () => {
        li.appendChild(ul);
        layoutMenuPositionEffect(li, ul);
      });
      li.addEventListener('mouseleave', (e: any) => {
        // relatedTarget 是标准属性；toElement 只有 Chromium 实现，Firefox 上取不到会直接 return，
        // 子菜单移开后永远收不起来
        const next: Node | null =
          e.relatedTarget ?? (e.toElement as Node | null | undefined) ?? null;
        if (!next) return;
        let curr: Node | null = next;
        while (curr) {
          // 如果路径里存在 ul 标签, 就不需要销毁
          if (curr === ul) return;
          curr = curr.parentNode;
        }
        if (ul.parentNode === li) li.removeChild(ul);
      });
    }
    return li;
  }
}
