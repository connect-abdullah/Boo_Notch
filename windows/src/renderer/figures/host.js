// Collects Hairline figures by name instead of mounting them, so React can mount one where it wants
// (the bench page's `hairline()` mounts straight away; BOO's Keep Awake view mounts the mug itself).
window.__booFigures = {};
window.hairline = (figure) => { window.__booFigures[figure.name] = figure; };
