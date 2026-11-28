import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { jsx } from "react/jsx-runtime";
// src/lib/parseHotkeys.ts
const reservedModifierKeywords = [
	"shift",
	"alt",
	"meta",
	"mod",
	"ctrl",
	"control"
];
function isMacOS() {
	if (typeof navigator === "undefined") return false;
	return /mac/i.test(navigator.userAgent) && !/iphone|ipad|ipod/i.test(navigator.userAgent);
}
const mappedKeys = {
	esc: "escape",
	return: "enter",
	left: "arrowleft",
	right: "arrowright",
	up: "arrowup",
	down: "arrowdown",
	ShiftLeft: "shift",
	ShiftRight: "shift",
	AltLeft: "alt",
	AltRight: "alt",
	MetaLeft: "meta",
	MetaRight: "meta",
	OSLeft: "meta",
	OSRight: "meta",
	ControlLeft: "ctrl",
	ControlRight: "ctrl"
};
function mapCode(key) {
	return (mappedKeys[key.trim()] || key.trim()).toLowerCase().replace(/key|digit|numpad/, "");
}
function isHotkeyModifier(key) {
	return reservedModifierKeywords.includes(key);
}
function parseKeysHookInput(keys, delimiter = ",") {
	return keys.toLowerCase().split(delimiter);
}
function parseHotkey(hotkey, splitKey = "+", sequenceSplitKey = ">", useKey = false, description, metadata) {
	let keys = [];
	let isSequence = false;
	hotkey = hotkey.trim();
	if (hotkey.includes(sequenceSplitKey)) {
		isSequence = true;
		keys = hotkey.toLocaleLowerCase().split(sequenceSplitKey).map((k) => mapCode(k));
	} else keys = hotkey.toLocaleLowerCase().split(splitKey).map((k) => mapCode(k));
	const modifiers = {
		alt: keys.includes("alt"),
		ctrl: keys.includes("ctrl") || keys.includes("control"),
		shift: keys.includes("shift"),
		meta: keys.includes("meta"),
		mod: keys.includes("mod"),
		useKey
	};
	const singleCharKeys = keys.filter((k) => !reservedModifierKeywords.includes(k));
	return {
		...modifiers,
		keys: singleCharKeys,
		description,
		isSequence,
		hotkey,
		metadata
	};
}
// src/lib/isHotkeyPressed.ts
(() => {
	if (typeof document !== "undefined") {
		document.addEventListener("keydown", (e) => {
			if (e.code === void 0) return;
			pushToCurrentlyPressedKeys([mapCode(e.code)]);
		});
		document.addEventListener("keyup", (e) => {
			if (e.code === void 0) return;
			removeFromCurrentlyPressedKeys([mapCode(e.code)]);
		});
	}
	if (typeof window !== "undefined") {
		window.addEventListener("blur", () => {
			currentlyPressedKeys.clear();
		});
		window.addEventListener("focus", () => {
			currentlyPressedKeys.clear();
		});
		window.addEventListener("contextmenu", () => {
			setTimeout(() => {
				currentlyPressedKeys.clear();
			}, 0);
		});
	}
	if (typeof document !== "undefined") document.addEventListener("visibilitychange", () => {
		currentlyPressedKeys.clear();
	});
})();
const currentlyPressedKeys = /* @__PURE__ */ new Set();
function isReadonlyArray(value) {
	return Array.isArray(value);
}
function isHotkeyPressed(key, delimiter = ",") {
	return (isReadonlyArray(key) ? key : key.split(delimiter)).every((hotkey) => currentlyPressedKeys.has(hotkey.trim().toLowerCase()));
}
function pushToCurrentlyPressedKeys(key) {
	const hotkeyArray = Array.isArray(key) ? key : [key];
	if (currentlyPressedKeys.has("meta")) currentlyPressedKeys.forEach((key) => {
		if (!isHotkeyModifier(key)) currentlyPressedKeys.delete(key.toLowerCase());
	});
	hotkeyArray.forEach((hotkey) => {
		currentlyPressedKeys.add(hotkey.toLowerCase());
	});
}
function removeFromCurrentlyPressedKeys(key) {
	const hotkeyArray = Array.isArray(key) ? key : [key];
	if (hotkeyArray.some((hotkey) => hotkey.toLowerCase() === "meta")) currentlyPressedKeys.clear();
	else hotkeyArray.forEach((hotkey) => {
		currentlyPressedKeys.delete(hotkey.toLowerCase());
	});
}
// src/lib/validators.ts
function maybePreventDefault(e, hotkey, preventDefault) {
	if (typeof preventDefault === "function" && preventDefault(e, hotkey) || preventDefault === true) e.preventDefault();
}
function isHotkeyEnabled(e, hotkey, enabled) {
	if (typeof enabled === "function") return enabled(e, hotkey);
	return enabled === true || enabled === void 0;
}
const FORM_TAGS_AND_ROLES = [
	"input",
	"textarea",
	"select",
	"searchbox",
	"slider",
	"spinbutton",
	"menuitem",
	"menuitemcheckbox",
	"menuitemradio",
	"option",
	"radio",
	"textbox"
];
function isKeyboardEventTriggeredByInput(ev) {
	return isHotkeyEnabledOnTag(ev, FORM_TAGS_AND_ROLES);
}
function isHotkeyEnabledOnTag(event, enabledOnTags = false) {
	const { target, composed } = event;
	let targetTagName;
	let targetRole;
	if (isCustomElement(target) && composed) {
		targetTagName = event.composedPath()[0] && event.composedPath()[0].tagName;
		targetRole = event.composedPath()[0] && event.composedPath()[0].role;
	} else {
		targetTagName = target && target.tagName;
		targetRole = target && target.role;
	}
	if (isReadonlyArray(enabledOnTags)) return Boolean(targetTagName && enabledOnTags?.some((tag) => tag.toLowerCase() === targetTagName.toLowerCase() || tag === targetRole));
	return Boolean(targetTagName && enabledOnTags && enabledOnTags);
}
function isCustomElement(element) {
	return !!element.tagName && !element.tagName.startsWith("-") && element.tagName.includes("-");
}
function isScopeActive(activeScopes, scopes) {
	if (activeScopes.length === 0 && scopes) return false;
	if (!scopes) return true;
	return activeScopes.some((scope) => scopes.includes(scope)) || activeScopes.includes("*");
}
const isHotkeyMatchingKeyboardEvent = (e, hotkey, ignoreModifiers = false) => {
	const { alt, meta, mod, shift, ctrl, keys, useKey } = hotkey;
	const { code, key: producedKey, ctrlKey, metaKey, shiftKey, altKey } = e;
	const mappedCode = mapCode(code);
	const altGraphKey = typeof e.getModifierState === "function" && e.getModifierState("AltGraph");
	if (!useKey && !keys?.includes(mappedCode) && ![
		"ctrl",
		"control",
		"unknown",
		"meta",
		"alt",
		"shift",
		"os"
	].includes(mappedCode)) return false;
	if (!ignoreModifiers) {
		if (alt !== altKey && mappedCode !== "alt") return false;
		if (shift !== shiftKey && mappedCode !== "shift") return false;
		if (mod) {
			if (isMacOS() ? !metaKey : !ctrlKey) return false;
		} else {
			if (meta !== metaKey && mappedCode !== "meta" && mappedCode !== "os") return false;
			if (ctrl !== ctrlKey && mappedCode !== "ctrl" && mappedCode !== "control") return false;
		}
		if (altGraphKey && !alt && !ctrl && !mod && ![
			"alt",
			"ctrl",
			"control"
		].includes(mappedCode)) return false;
	}
	if (useKey && keys?.length === 1) return keys.includes(producedKey.toLowerCase());
	if (keys && keys.length === 1 && keys.includes(mappedCode)) return true;
	if (keys && keys.length > 0) {
		if (!keys.includes(mappedCode)) return false;
		return isHotkeyPressed(keys);
	}
	if (!keys || keys.length === 0) return true;
	return false;
};
// src/lib/BoundHotkeysProxyProvider.tsx
const BoundHotkeysProxyProvider = createContext(void 0);
const useBoundHotkeysProxy = () => {
	return useContext(BoundHotkeysProxyProvider);
};
function BoundHotkeysProxyProviderProvider({ addHotkey, removeHotkey, children }) {
	return /* @__PURE__ */ jsx(BoundHotkeysProxyProvider.Provider, {
		value: {
			addHotkey,
			removeHotkey
		},
		children
	});
}
// src/lib/deepEqual.ts
function deepEqual(x, y) {
	if (x === y) return true;
	return !!(x && y && typeof x === "object" && typeof y === "object" && Object.keys(x).length === Object.keys(y).length && Object.keys(x).reduce((isEqual, key) => isEqual && deepEqual(x[key], y[key]), true));
}
// src/lib/HotkeysProvider.tsx
const HotkeysContext = createContext({
	hotkeys: [],
	activeScopes: [],
	toggleScope: () => {},
	enableScope: () => {},
	disableScope: () => {}
});
const useHotkeysContext = () => {
	return useContext(HotkeysContext);
};
const HotkeysProvider = ({ initiallyActiveScopes = ["*"], children }) => {
	const [internalActiveScopes, setInternalActiveScopes] = useState(initiallyActiveScopes);
	const [boundHotkeys, setBoundHotkeys] = useState([]);
	const enableScope = useCallback((scope) => {
		setInternalActiveScopes((prev) => {
			if (prev.includes("*")) return [scope];
			return Array.from(/* @__PURE__ */ new Set([...prev, scope]));
		});
	}, []);
	const disableScope = useCallback((scope) => {
		setInternalActiveScopes((prev) => {
			return prev.filter((s) => s !== scope);
		});
	}, []);
	const toggleScope = useCallback((scope) => {
		setInternalActiveScopes((prev) => {
			if (prev.includes(scope)) return prev.filter((s) => s !== scope);
			if (prev.includes("*")) return [scope];
			return Array.from(/* @__PURE__ */ new Set([...prev, scope]));
		});
	}, []);
	const addBoundHotkey = useCallback((hotkey) => {
		setBoundHotkeys((prev) => [...prev, hotkey]);
	}, []);
	const removeBoundHotkey = useCallback((hotkey) => {
		setBoundHotkeys((prev) => prev.filter((h) => !deepEqual(h, hotkey)));
	}, []);
	return /* @__PURE__ */ jsx(HotkeysContext.Provider, {
		value: {
			activeScopes: internalActiveScopes,
			hotkeys: boundHotkeys,
			enableScope,
			disableScope,
			toggleScope
		},
		children: /* @__PURE__ */ jsx(BoundHotkeysProxyProviderProvider, {
			addHotkey: addBoundHotkey,
			removeHotkey: removeBoundHotkey,
			children
		})
	});
};
// src/lib/useDeepEqualMemo.ts
function useDeepEqualMemo(value) {
	const ref = useRef(void 0);
	if (!deepEqual(ref.current, value)) ref.current = value;
	return ref.current;
}
// src/lib/useHotkeys.ts
const stopPropagation = (e) => {
	e.stopPropagation();
	e.preventDefault();
	e.stopImmediatePropagation();
};
const useSafeLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;
function getSerializableOptions(options) {
	if (!options) return void 0;
	const { enabled: _enabled, preventDefault: _preventDefault, ignoreEventWhen: _ignoreEventWhen, ...rest } = options;
	if (typeof _enabled === "function") return rest;
	return {
		...rest,
		enabled: _enabled
	};
}
function useHotkeys(keys, callback, options, dependencies) {
	const [ref, _setRef] = useState(null);
	const setRef = useCallback((instance) => {
		_setRef(instance);
		return () => _setRef(null);
	}, []);
	const hasTriggeredRef = useRef(false);
	const _options = !Array.isArray(options) ? options : !Array.isArray(dependencies) ? dependencies : void 0;
	const _keys = isReadonlyArray(keys) ? keys.join(_options?.delimiter) : keys;
	const _deps = Array.isArray(options) ? options : Array.isArray(dependencies) ? dependencies : void 0;
	const memoisedCB = useCallback(callback, _deps ?? []);
	const cbRef = useRef(memoisedCB);
	if (_deps) cbRef.current = memoisedCB;
	else cbRef.current = callback;
	const memoisedOptions = useDeepEqualMemo(getSerializableOptions(_options));
	const enabledRef = useRef(_options?.enabled);
	enabledRef.current = _options?.enabled;
	const preventDefaultRef = useRef(_options?.preventDefault);
	preventDefaultRef.current = _options?.preventDefault;
	const ignoreEventWhenRef = useRef(_options?.ignoreEventWhen);
	ignoreEventWhenRef.current = _options?.ignoreEventWhen;
	const { activeScopes } = useHotkeysContext();
	const proxy = useBoundHotkeysProxy();
	useSafeLayoutEffect(() => {
		if (enabledRef.current === false || !isScopeActive(activeScopes, memoisedOptions?.scopes)) return;
		let recordedKeys = [];
		const sequenceTimer = [];
		const listener = (e, isKeyUp = false) => {
			if (isKeyboardEventTriggeredByInput(e) && !isHotkeyEnabledOnTag(e, memoisedOptions?.enableOnFormTags)) return;
			if (ref !== null) {
				const rootNode = ref.getRootNode();
				if ((rootNode instanceof Document || rootNode instanceof ShadowRoot) && rootNode.activeElement !== ref && !ref.contains(rootNode.activeElement)) {
					stopPropagation(e);
					return;
				}
			}
			if (e.target?.isContentEditable && !memoisedOptions?.enableOnContentEditable) return;
			parseKeysHookInput(_keys, memoisedOptions?.delimiter).forEach((key, index) => {
				if (key.includes(memoisedOptions?.splitKey ?? "+") && key.includes(memoisedOptions?.sequenceSplitKey ?? ">")) {
					console.warn(`Hotkey ${key} contains both ${memoisedOptions?.splitKey ?? "+"} and ${memoisedOptions?.sequenceSplitKey ?? ">"} which is not supported.`);
					return;
				}
				const rec = recordedKeys[index] ||= [];
				const hotkey = parseHotkey(key, memoisedOptions?.splitKey, memoisedOptions?.sequenceSplitKey, memoisedOptions?.useKey, memoisedOptions?.description, memoisedOptions?.metadata);
				if (hotkey.isSequence) {
					clearTimeout(sequenceTimer[index]);
					sequenceTimer[index] = setTimeout(() => {
						rec.length = 0;
					}, memoisedOptions?.sequenceTimeoutMs ?? 1e3);
					const currentKey = hotkey.useKey ? e.key : mapCode(e.code);
					if (isHotkeyModifier(currentKey.toLowerCase())) return;
					rec.push(currentKey);
					if (currentKey !== hotkey.keys?.[rec.length - 1]) {
						rec.length = 0;
						clearTimeout(sequenceTimer[index]);
						return;
					}
					if (rec.length === hotkey.keys?.length) {
						maybePreventDefault(e, hotkey, preventDefaultRef.current);
						cbRef.current(e, hotkey);
						clearTimeout(sequenceTimer[index]);
						rec.length = 0;
					}
				} else if (isHotkeyMatchingKeyboardEvent(e, hotkey, memoisedOptions?.ignoreModifiers) || hotkey.keys?.includes("*")) {
					if (ignoreEventWhenRef.current?.(e)) return;
					if (isKeyUp && hasTriggeredRef.current) return;
					maybePreventDefault(e, hotkey, preventDefaultRef.current);
					if (!isHotkeyEnabled(e, hotkey, enabledRef.current)) return;
					cbRef.current(e, hotkey);
					if (!isKeyUp) hasTriggeredRef.current = true;
				}
			});
		};
		const handleKeyDown = (event) => {
			if (event.code === void 0) return;
			pushToCurrentlyPressedKeys(mapCode(event.code));
			if (memoisedOptions?.keydown === void 0 && memoisedOptions?.keyup !== true || memoisedOptions?.keydown) listener(event);
		};
		const handleKeyUp = (event) => {
			if (event.code === void 0) return;
			removeFromCurrentlyPressedKeys(mapCode(event.code));
			hasTriggeredRef.current = false;
			if (memoisedOptions?.keyup) listener(event, true);
		};
		const domNode = ref || _options?.document || document;
		domNode.addEventListener("keyup", handleKeyUp, _options?.eventListenerOptions);
		domNode.addEventListener("keydown", handleKeyDown, _options?.eventListenerOptions);
		if (proxy) parseKeysHookInput(_keys, memoisedOptions?.delimiter).forEach((key) => {
			proxy.addHotkey(parseHotkey(key, memoisedOptions?.splitKey, memoisedOptions?.sequenceSplitKey, memoisedOptions?.useKey, memoisedOptions?.description, memoisedOptions?.metadata));
		});
		return () => {
			domNode.removeEventListener("keyup", handleKeyUp, _options?.eventListenerOptions);
			domNode.removeEventListener("keydown", handleKeyDown, _options?.eventListenerOptions);
			if (proxy) parseKeysHookInput(_keys, memoisedOptions?.delimiter).forEach((key) => {
				proxy.removeHotkey(parseHotkey(key, memoisedOptions?.splitKey, memoisedOptions?.sequenceSplitKey, memoisedOptions?.useKey, memoisedOptions?.description, memoisedOptions?.metadata));
			});
			recordedKeys = [];
			sequenceTimer.forEach((timer) => clearTimeout(timer));
		};
	}, [
		ref,
		memoisedOptions,
		activeScopes,
		_keys
	]);
	return setRef;
}
// src/lib/useRecordHotkeys.ts
function useRecordHotkeys(useKey = false, blacklist = []) {
	const [keys, setKeys] = useState(/* @__PURE__ */ new Set());
	const [isRecording, setIsRecording] = useState(false);
	const blacklistSet = useMemo(() => {
		return new Set(blacklist.map((k) => k.toLowerCase()));
	}, [blacklist]);
	const handler = useCallback((event) => {
		if (event.code === void 0) return;
		const mappedKey = mapCode(useKey ? event.key : event.code).toLowerCase();
		if (blacklistSet.has(mappedKey)) return;
		event.preventDefault();
		event.stopPropagation();
		setKeys((prev) => {
			const newKeys = new Set(prev);
			newKeys.add(mappedKey);
			return newKeys;
		});
	}, [useKey, blacklistSet]);
	const stop = useCallback(() => {
		setIsRecording(false);
	}, []);
	const start = useCallback(() => {
		setKeys(/* @__PURE__ */ new Set());
		setIsRecording(true);
	}, []);
	const resetKeys = useCallback(() => {
		setKeys(/* @__PURE__ */ new Set());
	}, []);
	useEffect(() => {
		if (typeof document !== "undefined" && isRecording) {
			document.addEventListener("keydown", handler);
			return () => {
				document.removeEventListener("keydown", handler);
			};
		}
	}, [isRecording, handler]);
	return [keys, {
		start,
		stop,
		resetKeys,
		isRecording
	}];
}
export { HotkeysProvider, isHotkeyPressed, useHotkeys, useHotkeysContext, useRecordHotkeys };
