// The browser side of an Angular kit: one Angular application (zoneless) starts when the script loads, and every
// component or host-like directive of the package gets a React component of the same name. The React component keeps
// an element for Angular to mount into (createComponent on a host element made here), sets Angular inputs with
// setInput, turns outputs into onXxx props and projects React children through <ng-content>.
import '@angular/compiler';
import * as core from '@angular/core';
import { createApplication } from '@angular/platform-browser';
/*IMPORTS*/
var MODS = [/*MODS*/];
var DATA = /*DATA*/;
var NS = /*NS*/;
var React = window.React, ReactDOM = window.ReactDOM;
var zoneless = core.provideZonelessChangeDetection || core.provideExperimentalZonelessChangeDetection;
var providers = [zoneless ? zoneless() : []];
/*PROVIDERS*/
var ready = createApplication({ providers: providers }).then(function (app) { return app; });
ready.catch(function (e) { console.error('[kit ' + NS + '] Angular did not start', e); });
var ns = window[NS] || (window[NS] = {});
ns.ready = ready;

function cap(s) { return s.replace(/(^|[-_.:])(\w)/g, function (_, __, c) { return c.toUpperCase(); }); }
function hostClass(c, Dir) {
  var ins = c.inputs.map(function (i) { return i.name; });
  var outs = c.outputs.map(function (o) { return o.name; });
  var H = class {};
  core.Component({ selector: 'hk-host', standalone: true, template: '<ng-content></ng-content>',
    hostDirectives: [{ directive: Dir, inputs: ins, outputs: outs }] })(H);
  return H;
}
var hosts = {};
function classOf(c) {
  var C = MODS[c.mod][c.cls];
  if (c.directive) return hosts[c.id] || (hosts[c.id] = hostClass(c, C));
  return C;
}
function applyHost(el, className, style) {
  if (className !== undefined) {
    (el.__hkc || []).forEach(function (n) { el.classList.remove(n); });
    el.__hkc = String(className || '').split(/\s+/).filter(Boolean);
    el.__hkc.forEach(function (n) { el.classList.add(n); });
  }
  if (style) for (var k in style) { try { el.style[k] = style[k]; } catch (e) {} }
}

function wrap(c) {
  var W = React.forwardRef(function Kit(props, fref) {
    var mount = React.useRef(null), box = React.useRef(null), pr = React.useRef(props), last = React.useRef({});
    pr.current = props;
    var st = React.useState(null), proj = st[0], setProj = st[1];
    React.useLayoutEffect(function () {
      var dead = false, ref = null, host = document.createElement(c.tag);
      host.setAttribute('data-hk', c.id);
      (c.attrs || []).forEach(function (a) { host.setAttribute(a[0], a[1]); });
      var container = document.createElement('div');
      container.style.display = 'contents';
      mount.current.appendChild(host);
      ready.then(function (app) {
        if (dead) return;
        var nodes = (c.slots || ['*']).map(function (s, i) { return i === 0 || s === '*' ? [container] : []; });
        ref = core.createComponent(classOf(c), { hostElement: host, environmentInjector: app.injector, projectableNodes: nodes });
        app.attachView(ref.hostView);
        box.current = ref;
        c.outputs.forEach(function (o) {
          var out = ref.instance[o.prop];
          if (out && out.subscribe) out.subscribe(function (v) {
            var f = pr.current['on' + cap(o.name)];
            if (typeof f === 'function') f(v);
          });
        });
        setProj(container);
        flush();
      });
      function flush() {
        if (!box.current) return;
        var p = pr.current, changed = false;
        c.inputs.forEach(function (i) {
          if (p[i.name] !== undefined && p[i.name] !== last.current[i.name]) {
            try { box.current.setInput(i.name, p[i.name]); last.current[i.name] = p[i.name]; changed = true; } catch (e) {}
          }
        });
        if (changed) box.current.changeDetectorRef.detectChanges();
        applyHost(host, p.className, p.style);
      }
      mount.current.__hkFlush = flush;
      return function () { dead = true; try { if (ref) ref.destroy(); } catch (e) {} host.remove(); };
    }, []);
    React.useLayoutEffect(function () { if (mount.current && mount.current.__hkFlush) mount.current.__hkFlush(); });
    React.useImperativeHandle(fref, function () { return mount.current && mount.current.firstChild; });
    return React.createElement(React.Fragment, null,
      React.createElement('span', { ref: mount, style: { display: 'contents' } }),
      proj ? ReactDOM.createPortal(props.children, proj) : null);
  });
  W.displayName = c.id;
  return W;
}
DATA.forEach(function (c) { ns[c.id] = wrap(c); });
/*ROOT*/
