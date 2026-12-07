// SPDX-License-Identifier: GPL-2.0-or-later
import QtQuick
import org.kde.kwin
import "../code/logic.js" as Logic

Item {
    id: root

    property var controller: null
    property var config: ({})

    function loadConfig() {
        function flag(key, def) {
            const v = KWin.readConfig(key, def);
            return v === true || v === "true";
        }
        config.panelAtBottom = flag("panelAtBottom", false);
        config.edges = {
            top: flag("manageTop", true),
            bottom: flag("manageBottom", true),
            left: flag("manageLeft", true),
            right: flag("manageRight", true)
        };
        config.edgeSize = Math.max(1, Number(KWin.readConfig("edgeSize", 2)));
        revealTimer.interval = Math.max(0, Number(KWin.readConfig("revealDelay", 0)));
        hideTimer.interval = Math.max(0, Number(KWin.readConfig("hideDelay", 300)));
    }

    // Collapses bursts of signals into one update.
    function schedule() {
        updateTimer.restart();
    }

    Timer { id: updateTimer; interval: 0; onTriggered: root.controller.update() }
    Timer { id: revealTimer; onTriggered: root.controller.reveal() }
    Timer { id: hideTimer; onTriggered: root.controller.conceal() }

    Connections {
        target: Workspace
        function onWindowActivated(window) { root.schedule(); }
        function onWindowAdded(window) {
            if (window && window.dock) root.controller.invalidate();
            root.schedule();
        }
        function onWindowRemoved(window) {
            root.controller.forget(window);
            root.schedule();
        }
        function onCursorPosChanged() { root.controller.pointerMoved(); }
        function onScreensChanged() { root.schedule(); }
    }

    Connections {
        target: Options
        function onConfigChanged() {
            root.controller.shutdown();
            root.loadConfig();
            root.controller.invalidate();
            root.schedule();
        }
    }

    // Per-window signals. These disconnect automatically when the script unloads.
    Instantiator {
        model: WindowModel {}
        delegate: Connections {
            required property var window
            target: window
            function onKeepAboveChanged() { root.controller.keepAboveChanged(window); }
            function onKeepBelowChanged() { root.schedule(); }
            function onTransientChanged() { root.schedule(); }
            function onHiddenChanged() { if (window.dock) root.schedule(); }
            function onFrameGeometryChanged() { if (window.dock) root.schedule(); }
        }
    }

    Component.onCompleted: {
        loadConfig();
        controller = Logic.createController({
            workspace: Workspace,
            config: config,
            maximizeArea: output => Workspace.clientArea(
                Workspace.MaximizeArea !== undefined ? Workspace.MaximizeArea : 2,
                output, Workspace.currentDesktop),
            startReveal: () => revealTimer.restart(),
            stopReveal: () => revealTimer.stop(),
            startHide: () => { if (!hideTimer.running) hideTimer.start(); },
            stopHide: () => hideTimer.stop()
        });
        schedule();
    }

    Component.onDestruction: {
        if (controller) controller.shutdown();
    }
}
