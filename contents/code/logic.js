// SPDX-License-Identifier: GPL-2.0-or-later
//
// A script cannot move a Plasma panel (a layer-shell surface) to another layer.
// But "Keep Above" windows share the panel's layer, where raise order decides
// who is on top. So we move the WINDOWS instead of the panel:
//   default mode : only the focused window (and its parents) gets Keep Above
//   bottom mode  : every window gets Keep Above
//   reveal       : we take Keep Above away again and raise the panel

function createController(env) {
    var ws = env.workspace;
    var owned = {};          // id -> window whose keepAbove WE switched on
    var revealed = null;     // { output, edge, depth } while the panel is in front
    var pending = null;      // edge hit, waiting for the reveal delay
    var needRestack = true;
    var busy = false;        // true while we change keepAbove ourselves

    function id(w) { return String(w.internalId); }

    function list() {
        var src = ws.stackingOrder, out = [];
        for (var i = 0; i < src.length; ++i) {
            if (src[i] && !src[i].deleted) out.push(src[i]);
        }
        return out;
    }

    function isShell(w) {
        return String(w.resourceClass).indexOf("plasmashell") !== -1;
    }

    // Ordinary application windows and dialogs: the only ones we ever change.
    function isCandidate(w) {
        return !!w && !w.deleted && w.managed !== false
            && (w.normalWindow || w.dialog || w.utility)
            && !w.dock && !w.desktopWindow && !w.appletPopup && !w.popupWindow
            && !(isShell(w) && w.skipTaskbar);
    }

    // Launcher, system tray popup and the like: leave everything as it is.
    function isShellPopup(w) {
        return !!w && !w.desktopWindow
            && (w.appletPopup || w.popupWindow || w.dock || (isShell(w) && w.skipTaskbar));
    }

    function edgeOf(panel) {
        var g = panel.output.geometry, p = panel.frameGeometry;
        if (p.width >= p.height) {
            return (p.y + p.height / 2 < g.y + g.height / 2) ? "top" : "bottom";
        }
        return (p.x + p.width / 2 < g.x + g.width / 2) ? "left" : "right";
    }

    // "Always visible" panels reserve screen space. "Windows Go Below" ones do not.
    function reservesSpace(panel, edge) {
        var g = panel.output.geometry, a = env.maximizeArea(panel.output), p = panel.frameGeometry;
        var gap = {
            top: a.y - g.y,
            bottom: (g.y + g.height) - (a.y + a.height),
            left: a.x - g.x,
            right: (g.x + g.width) - (a.x + a.width)
        }[edge];
        var thickness = (edge === "top" || edge === "bottom") ? p.height : p.width;
        return gap >= thickness / 2;
    }

    function panels() {
        return list().filter(function (w) {
            if (!w.dock || !isShell(w) || w.hidden || !w.output) return false;
            var e = edgeOf(w);
            return env.config.edges[e] && !reservesSpace(w, e);
        });
    }

    function setAbove(w, value) {
        busy = true;
        w.keepAbove = value;
        busy = false;
    }

    function releaseExcept(keep) {
        Object.keys(owned).forEach(function (key) {
            if (keep[key]) return;
            var w = owned[key];
            delete owned[key];
            if (w && !w.deleted) setAbove(w, false);
        });
    }

    // The focused window preceded by its parents (bottom to top).
    function focusChain(w) {
        var chain = [], seen = {};
        while (isCandidate(w) && !seen[id(w)]) {
            seen[id(w)] = true;
            chain.unshift(w);
            w = w.transientFor;
        }
        return chain;
    }

    function update() {
        var active = ws.activeWindow;
        if (panels().length === 0) {
            releaseExcept({});
            revealed = null;
            needRestack = true;
            return;
        }
        if (isShellPopup(active)) return;

        if (revealed) {
            // A window that was just focused ends the reveal once the pointer is away.
            if (held()) {
                releaseExcept({});
                return;
            }
            revealed = null;
            needRestack = true;
        }

        var order = list().filter(isCandidate);
        var userAbove = order.filter(function (w) { return w.keepAbove && !owned[id(w)]; });
        var wanted = env.config.panelAtBottom ? order : focusChain(active);
        wanted = wanted.filter(function (w) {
            return !w.keepBelow && !(w.keepAbove && !owned[id(w)]);
        });

        var keep = {};
        wanted.forEach(function (w) { keep[id(w)] = true; });
        releaseExcept(keep);

        var changed = false;
        wanted.forEach(function (w) {
            if (!owned[id(w)]) {
                owned[id(w)] = w;
                setAbove(w, true);
                changed = true;
            }
        });

        // In bottom mode a plain focus change must not reorder anything, so we
        // only restack when something was promoted or the panel was raised.
        var restack = env.config.panelAtBottom ? (needRestack || changed)
                                               : wanted.length > 0;
        if (restack) {
            // Read the order again: a new window only takes its real place
            // among the others once it has been promoted.
            if (env.config.panelAtBottom) {
                wanted = list().filter(function (w) { return owned[id(w)]; });
            }
            wanted.forEach(function (w) { ws.raiseWindow(w); });
            // Windows the user keeps above stay above.
            userAbove.forEach(function (w) { ws.raiseWindow(w); });
        }
        needRestack = false;
    }

    function atEdge(pos, g, edge) {
        var s = env.config.edgeSize;
        var inX = pos.x >= g.x && pos.x < g.x + g.width;
        var inY = pos.y >= g.y && pos.y < g.y + g.height;
        if (!inX || !inY) return false;
        if (edge === "top") return pos.y < g.y + s;
        if (edge === "bottom") return pos.y >= g.y + g.height - s;
        if (edge === "left") return pos.x < g.x + s;
        return pos.x >= g.x + g.width - s;
    }

    // Strip along the screen edge, as deep as the panel.
    function inZone(pos, zone) {
        var g = zone.output.geometry, d = zone.depth;
        if (pos.x < g.x || pos.x >= g.x + g.width || pos.y < g.y || pos.y >= g.y + g.height) return false;
        if (zone.edge === "top") return pos.y < g.y + d;
        if (zone.edge === "bottom") return pos.y >= g.y + g.height - d;
        if (zone.edge === "left") return pos.x < g.x + d;
        return pos.x >= g.x + g.width - d;
    }

    function hitTest() {
        var pos = ws.cursorPos, all = panels();
        for (var i = 0; i < all.length; ++i) {
            var p = all[i], e = edgeOf(p), g = p.output.geometry, f = p.frameGeometry;
            if (!atEdge(pos, g, e)) continue;
            var depth = e === "top" ? f.y + f.height - g.y
                      : e === "bottom" ? g.y + g.height - f.y
                      : e === "left" ? f.x + f.width - g.x
                      : g.x + g.width - f.x;
            return { output: p.output, edge: e, depth: depth };
        }
        return null;
    }

    function blocked(zone) {
        var a = ws.activeWindow;
        if (!a) return false;
        if (a.move || a.resize) return true;     // dragging a window to the edge
        return a.fullScreen && a.output && a.output.name === zone.output.name;
    }

    function reveal() {
        var zone = pending;
        pending = null;
        if (!zone || blocked(zone) || !inZone(ws.cursorPos, zone)) return;
        revealed = zone;
        releaseExcept({});
        panels().forEach(function (p) {
            if (p.output.name === zone.output.name && edgeOf(p) === zone.edge) ws.raiseWindow(p);
        });
    }

    function onShellPopup(pos) {
        return list().some(function (w) {
            var f = w.frameGeometry;
            return isShell(w) && !w.hidden && (w.tooltip || w.appletPopup || w.popupWindow)
                && pos.x >= f.x && pos.x < f.x + f.width
                && pos.y >= f.y && pos.y < f.y + f.height;
        });
    }

    function held() {
        return inZone(ws.cursorPos, revealed) || onShellPopup(ws.cursorPos);
    }

    function conceal() {
        if (!revealed || held()) return;
        if (isShellPopup(ws.activeWindow)) return;   // wait until the popup closes
        revealed = null;
        needRestack = true;
        update();
    }

    function pointerMoved() {
        if (revealed) {
            if (held()) env.stopHide();
            else env.startHide();
            return;
        }
        var zone = hitTest();
        if (!zone || blocked(zone)) {
            pending = null;
            env.stopReveal();
        } else if (!pending) {
            pending = zone;
            env.startReveal();
        }
    }

    return {
        update: update,
        pointerMoved: pointerMoved,
        reveal: reveal,
        conceal: conceal,
        // A new panel starts on top of everything, so the order must be redone.
        invalidate: function () { needRestack = true; },
        // The user toggled Keep Above by hand: the flag is theirs from now on.
        keepAboveChanged: function (w) { if (!busy && w) delete owned[id(w)]; },
        forget: function (w) { if (w) delete owned[id(w)]; },
        shutdown: function () { revealed = null; releaseExcept({}); }
    };
}
