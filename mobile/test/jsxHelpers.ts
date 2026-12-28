/**
 * JSX inspection helpers for the pure *View components (CODING_STANDARDS §6).
 * Expands plain function components and React.memo wrappers, but not the
 * react-native mocks from register.mjs (View/Text/Pressable/…), and
 * resolves Pressable style functions with pressed=false.
 */
const RN_MOCK_NAMES = new Set([
  "View",
  "Text",
  "Pressable",
  "Modal",
  "ScrollView",
  "Switch",
  "TextInput",
  "ActivityIndicator",
  "StatusBar",
]);

function expand(element: any): any {
  if (!element || typeof element !== "object") return element;
  const type = element.type;
  if (typeof type === "function" && !RN_MOCK_NAMES.has(type.name)) {
    if (type.prototype?.isReactComponent) {
      const instance = new type(element.props);
      instance.props = element.props;
      return expand(instance.render());
    }
    return expand(type(element.props));
  }
  // React.memo wrapper: { $$typeof, type: fn }
  if (type && typeof type === "object" && typeof type.type === "function") {
    return expand(type.type(element.props));
  }
  return element;
}

export function collectNodes(element: any, acc: any[] = []): any[] {
  if (element === null || element === undefined || element === false) {
    return acc;
  }
  if (typeof element === "string" || typeof element === "number") {
    acc.push({ text: String(element) });
    return acc;
  }
  if (Array.isArray(element)) {
    element.forEach((c) => collectNodes(c, acc));
    return acc;
  }
  const node = expand(element);
  if (!node || typeof node !== "object") return collectNodes(node, acc);
  if (node.props) {
    if (node.props.style) {
      const style =
        typeof node.props.style === "function"
          ? node.props.style({ pressed: false })
          : node.props.style;
      acc.push({ style, children: node.props.children, type: node.type, props: node.props });
    } else if (node.props.onPress) {
      acc.push({ children: node.props.children, type: node.type, props: node.props });
    }
    if (node.props.children !== undefined) {
      collectNodes(node.props.children, acc);
    }
  }
  return acc;
}

export function findTexts(element: any): string[] {
  return collectNodes(element)
    .filter((n) => typeof n.text === "string")
    .map((n) => n.text.trim())
    .filter(Boolean);
}

export function findPressables(element: any): any[] {
  return collectNodes(element)
    .filter((n) => n.props?.onPress)
    .map((n) => ({ props: n.props }));
}

export function styleObjects(nodes: any[]): any[] {
  return nodes.flatMap((n) => {
    if (!n.style) return [];
    const styles = Array.isArray(n.style) ? n.style : [n.style];
    return styles.filter((s: any) => s && typeof s === "object");
  });
}

export function hasStyleProperty(
  nodes: any[],
  property: string,
  expectedValue: any
): boolean {
  return styleObjects(nodes).some((s) => s[property] === expectedValue);
}

export function countTabularNums(nodes: any[]): number {
  return styleObjects(nodes).filter(
    (s) =>
      Array.isArray(s.fontVariant) && s.fontVariant.includes("tabular-nums")
  ).length;
}
