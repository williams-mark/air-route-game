"use strict";

const palettes = [
  {
    id: "polar-dispatch",
    name: "Polar Dispatch",
    description: "A midnight navigation chart with ice-teal selection, thin graticules and tabular figures. Built around long map sessions and a clear selected route.",
  },
  {
    id: "pacific-atlas",
    name: "Pacific Atlas",
    description: "Sea-glass water, pale land, serif headings and chart rules. Gives coastlines and major hubs the visual weight of a printed atlas.",
  },
  {
    id: "pacific-ledger",
    name: "Pacific Ledger",
    description: "Sea-glass water and cream coastlines meet a warm paper inspector. Terracotta marks the selected route, while serif headings and fine rules give the forecasts the feel of a printed ledger.",
  },
  {
    id: "jet-age-ledger",
    name: "Jet Age Ledger",
    description: "Warm stock, brick-red highlights and ruled figures. Treats route forecasts as an airline planning ledger, with restrained cartography alongside it.",
  },
  {
    id: "signal-board",
    name: "Signal Board",
    description: "A graphite operations board with a yellow selection signal, squared controls and a left-hand inspector. Suits capacity checks and quick comparisons.",
  },
  {
    id: "network-diagram",
    name: "Network Diagram",
    description: "Violet routes on a schematic grid with simplified connections and uniform station symbols. Makes network structure easy to follow when geography is secondary.",
  },
  {
    id: "daybreak",
    name: "Daybreak",
    description: "Rosewater and plum with rounded panels and a soft map gradient. A lighter, calmer direction for players learning how to compare routes.",
  },
];

const airports = {
  NRT: { city: "Tokyo", map: [170, 280], schematic: [150, 242], label: [-10, 20, "right"] },
  ANC: { city: "Anchorage", map: [586, 113], schematic: [510, 108], label: [11, -12, "left"] },
  SEA: { city: "Seattle", map: [851, 192], schematic: [808, 155], label: [10, -11, "left"] },
  SFO: { city: "San Francisco", map: [846, 263], schematic: [846, 278], label: [12, 14, "left"] },
  HNL: { city: "Honolulu", map: [553, 375], schematic: [553, 368], label: [10, 19, "left"] },
};

const routes = [
  {
    from: "SEA", to: "NRT", state: "Proposed", load: 84, aircraft: "787-9",
    frequency: "5 / week", profit: "+$184,000", tone: "good", curve: 119,
    decision: "Forecast clears the target with room for a slower opening month.",
  },
  {
    from: "SFO", to: "HNL", state: "Scheduled", load: 72, aircraft: "737 MAX 8",
    frequency: "7 / week", profit: "+$48,000", tone: "watch", curve: 38,
    decision: "Close to the target. Check the next demand report before adding frequency.",
  },
  {
    from: "NRT", to: "HNL", state: "Scheduled", load: 91, aircraft: "787-9",
    frequency: "6 / week", profit: "+$239,000", tone: "good", curve: 53,
    decision: "Strong demand supports the current schedule.",
  },
  {
    from: "SEA", to: "ANC", state: "Scheduled", load: 62, aircraft: "737-800",
    frequency: "4 / week", profit: "−$27,000", tone: "risk", curve: 33,
    decision: "Below target and losing money. Review the aircraft size or weekly frequency.",
  },
];

const statusLabels = { good: "On target", watch: "Watch", risk: "At risk" };
const mapKeys = {
  network: [["selected", "Selected route"], ["scheduled", "Scheduled"], ["proposed", "Proposed"]],
  load: [["good", "On target · 80%+"], ["watch", "Watch · 70–79%"], ["risk", "At risk · below 70%"]],
};
const swatchRoles = [
  ["surface", "Surface"], ["panel", "Panel"], ["map", "Water"], ["text", "Text"],
  ["accent", "Selection"], ["good", "On target"], ["watch", "Watch"], ["risk", "At risk"],
];

// Hand-drawn coastlines for an illustrative North Pacific chart.
const coastlines = [
  "M0 0H394L387 14 365 24 345 46 323 47 311 73 286 74 287 96 265 104 259 130 237 139 226 164 231 181 214 188 210 159 222 131 222 108 215 87 199 95 181 112 168 146 154 166 147 194 125 207 117 234 104 242 99 272 75 288 76 307 54 312 56 330 36 358 15 367 0 360Z",
  "M133 282L151 269 163 269 177 246 180 224 190 210 201 220 199 239 190 249 182 270 169 283 148 291 138 299 129 296Z",
  "M185 204L193 194 207 194 211 202 204 213 193 215Z",
  "M166 183L175 163 176 146 184 130 189 142 184 166 178 186Z",
  "M0 377L29 376 40 387 42 409 30 424 22 447 10 456 0 451Z",
  "M578 0H1000V470H978L956 435 953 403 930 385 929 363 908 336 901 327 895 345 905 360 907 380 894 371 886 351 873 334 866 310 849 291 840 273 830 247 834 226 839 205 828 188 811 189 807 178 817 174 805 156 795 155 776 131 759 132 746 111 729 106 725 92 699 84 668 84 653 72 623 78 613 96 591 107 563 113 553 127 528 137 504 139 481 153 448 154 425 165 414 161 445 145 468 137 484 117 515 108 540 93 554 87 562 67 549 53 557 34Z",
  "M790 151L797 151 810 170 811 184 804 180 798 170Z",
  "M455 156L465 154 464 158 453 160Z M421 170L430 167 431 171 421 173Z M389 175L397 173 398 177 390 179Z M357 176L366 174 367 178 356 180Z",
  "M544 372L548 369 553 374 549 378 544 376Z M558 378L564 377 566 381 560 384Z M572 384L579 389 580 396 573 398 568 391Z",
].map((path) => new Path2D(path));

const specimen = document.querySelector("#specimen");
const canvas = document.querySelector("#map");
const context = canvas.getContext("2d");
let selectedRoute = 0;
let selectedLayer = "network";

function addPaletteChoices() {
  const options = document.querySelector("#palette-options");
  for (const { id, name } of palettes) {
    const label = document.createElement("label");
    const input = document.createElement("input");
    input.type = "radio";
    input.name = "palette";
    input.value = id;
    const face = document.createElement("span");
    const dot = document.createElement("i");
    dot.className = "palette-dot";
    dot.dataset.palette = id;
    dot.ariaHidden = "true";
    face.append(dot, name);
    label.append(input, face);
    options.append(label);
    input.addEventListener("change", () => selectPalette(id));
  }
}

function selectPalette(id) {
  const palette = palettes.find((option) => option.id === id) ?? palettes[0];
  specimen.dataset.palette = palette.id;
  document.querySelector(`input[name="palette"][value="${palette.id}"]`).checked = true;
  document.querySelector("#design-title").textContent = palette.name;
  document.querySelector("#design-description").textContent = palette.description;

  const style = getComputedStyle(specimen);
  const swatches = swatchRoles.map(([token, label]) => {
    const value = style.getPropertyValue(`--${token}`).trim();
    const swatch = document.createElement("li");
    const chip = document.createElement("span");
    chip.className = "chip";
    chip.style.backgroundColor = value;
    const code = document.createElement("code");
    code.textContent = value;
    swatch.append(chip, label, code);
    return swatch;
  });
  document.querySelector("#swatches").replaceChildren(...swatches);
  drawMap();
}

function addRouteChoices() {
  const container = document.querySelector("#routes");
  for (const [index, route] of routes.entries()) {
    const button = document.createElement("button");
    button.type = "button";
    const code = document.createElement("span");
    code.className = "route-code";
    code.textContent = `${route.from} → ${route.to}`;
    const load = document.createElement("span");
    load.className = `route-list-status ${route.tone}`;
    load.textContent = `${route.load}%`;
    button.append(code, load);
    button.addEventListener("click", () => selectRoute(index));
    container.append(button);
  }
}

function selectRoute(index) {
  selectedRoute = index;
  const route = routes[index];
  document.querySelector("#route-title").textContent = `${route.from} → ${route.to}`;
  document.querySelector("#route-cities").textContent = `${airports[route.from].city} to ${airports[route.to].city}`;
  document.querySelector("#route-detail").innerHTML = `
    <span class="route-status ${route.tone}">${route.state} · ${statusLabels[route.tone]}</span>
    <dl>
      <div><dt>Aircraft</dt><dd>${route.aircraft}</dd></div>
      <div><dt>Frequency</dt><dd>${route.frequency}</dd></div>
      <div><dt>Forecast load</dt><dd class="${route.tone}">${route.load}%</dd></div>
      <div><dt>Weekly profit</dt><dd>${route.profit}</dd></div>
    </dl>
    <p class="decision">${route.decision}</p>`;
  for (const [buttonIndex, button] of Array.from(document.querySelector("#routes").children).entries()) {
    button.setAttribute("aria-pressed", String(buttonIndex === index));
  }
  drawMap();
}

function selectLayer(layer) {
  selectedLayer = layer;
  const keys = mapKeys[layer].map(([type, label]) => {
    const item = document.createElement("li");
    const line = document.createElement("span");
    line.className = `key-line ${type}`;
    line.ariaHidden = "true";
    item.append(line, label);
    return item;
  });
  document.querySelector("#map-key").replaceChildren(...keys);
  document.querySelector("#map-caption").textContent =
    `Illustrative North Pacific ${layer === "load" ? "load-factor" : "network"} map. Route values and selection controls are available under Pacific routes and Selected route.`;
  drawMap();
}

function drawMap() {
  const { width, height } = canvas.getBoundingClientRect();
  const density = window.devicePixelRatio || 1;
  canvas.width = Math.round(width * density);
  canvas.height = Math.round(height * density);
  context.setTransform(density, 0, 0, density, 0, 0);

  const theme = getComputedStyle(specimen);
  const color = (role) => theme.getPropertyValue(`--${role}`).trim();
  const diagram = specimen.dataset.palette === "network-diagram";
  const xScale = width / 1000;
  const yScale = height / 470;
  const layout = diagram ? "schematic" : "map";
  const point = (code) => {
    const [x, y] = airports[code][layout];
    return [x * xScale, y * yScale];
  };

  context.fillStyle = color("map");
  if (specimen.dataset.palette === "daybreak") {
    const gradient = context.createLinearGradient(0, 0, width, height);
    gradient.addColorStop(0, color("panel"));
    gradient.addColorStop(1, color("map"));
    context.fillStyle = gradient;
  }
  context.fillRect(0, 0, width, height);
  drawBaseMap(color, width, height, xScale, yScale, diagram);

  // Draw the selection last so a crossing can't hide it.
  for (const [index, route] of routes.entries()) {
    if (index !== selectedRoute) drawRoute(route, false, point, color, diagram, yScale);
  }
  drawRoute(routes[selectedRoute], true, point, color, diagram, yScale);
  drawAirports(point, color, diagram, width);
}

function drawBaseMap(color, width, height, xScale, yScale, diagram) {
  context.strokeStyle = color("grid");
  context.lineWidth = 1;
  context.beginPath();
  for (let x = 0; x < width; x += width / 10) {
    context.moveTo(x, 0);
    context.lineTo(x, height);
  }
  for (let y = 0; y < height; y += height / 7) {
    context.moveTo(0, y);
    context.lineTo(width, y);
  }
  context.stroke();

  if (diagram) return;

  context.save();
  context.scale(xScale, yScale);
  context.fillStyle = color("land");
  context.lineWidth = 1.8;
  for (const coast of coastlines) {
    context.fill(coast);
    context.stroke(coast);
  }
  context.restore();

  const labels = [
    ["NORTH PACIFIC", 486, 300], ["JAPAN", 110, 334],
    ["ALASKA", 638, 55], ["NORTH AMERICA", 895, 105],
  ];
  context.textAlign = "center";
  context.fillStyle = color("muted");
  context.globalAlpha = .8;
  context.font = `650 ${width < 540 ? 8 : 11}px Consolas, monospace`;
  for (const [label, x, y] of labels) {
    context.fillText(label, x * xScale, y * yScale);
  }
  context.globalAlpha = 1;
}

function drawRoute(route, selected, point, color, diagram, yScale) {
  const [x1, y1] = point(route.from);
  const [x2, y2] = point(route.to);
  const loading = selectedLayer === "load";
  const stroke = loading ? route.tone : selected ? "accent" : "muted";
  const loadDash = { good: [], watch: [7, 4], risk: [2, 5] };
  const dash = loading ? loadDash[route.tone] : route.state === "Proposed" ? [8, 5] : [];
  context.lineCap = "round";
  context.lineJoin = "round";
  context.beginPath();
  context.moveTo(x1, y1);
  if (diagram) {
    const inset = (x2 - x1) * .22;
    context.lineTo(x1 + inset, (y1 + y2) / 2);
    context.lineTo(x2 - inset, (y1 + y2) / 2);
    context.lineTo(x2, y2);
  } else {
    context.quadraticCurveTo((x1 + x2) / 2, (y1 + y2) / 2 - route.curve * yScale, x2, y2);
  }

  if (selected) {
    context.strokeStyle = color("map");
    context.lineWidth = 7;
    context.stroke();
  }
  context.strokeStyle = color(stroke);
  context.lineWidth = selected ? 3.5 : 1.8;
  context.globalAlpha = loading || selected ? 1 : .64;
  context.setLineDash(dash);
  context.stroke();
  context.setLineDash([]);
  context.globalAlpha = 1;
}

function drawAirports(point, color, diagram, width) {
  const route = routes[selectedRoute];
  context.font = `700 ${width < 500 ? 10 : 12}px Consolas, monospace`;
  for (const [code, airport] of Object.entries(airports)) {
    const [x, y] = point(code);
    const selected = code === route.from || code === route.to;
    const [dx, dy, alignment] = airport.label;
    context.beginPath();
    const radius = selected ? 5.3 : 3.6;
    if (diagram) {
      context.rect(x - radius, y - radius, radius * 2, radius * 2);
    } else {
      context.arc(x, y, radius, 0, Math.PI * 2);
    }
    context.fillStyle = color(selected ? "accent" : "map");
    context.strokeStyle = color(selected ? "accent" : "muted");
    context.lineWidth = 1.5;
    context.fill();
    context.stroke();
    context.textAlign = alignment;
    context.strokeStyle = color("map");
    context.lineWidth = 3;
    context.strokeText(code, x + dx, y + dy);
    context.fillStyle = color(selected ? "accent" : "text");
    context.fillText(code, x + dx, y + dy);
  }
}

addPaletteChoices();
addRouteChoices();
selectPalette(location.hash.slice(1));
selectLayer("network");
selectRoute(0);
window.addEventListener("hashchange", () => selectPalette(location.hash.slice(1)));
for (const input of document.querySelectorAll('input[name="layer"]')) {
  input.addEventListener("change", () => selectLayer(input.value));
}
new ResizeObserver(drawMap).observe(canvas);
