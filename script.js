const canvas = document.getElementById('canvas');
const ctx = canvas.getContext('2d');

// Scene & boundary configuration
const scene = {
    width: window.innerWidth,
    height: window.innerHeight,
    centerX: window.innerWidth / 2,
    centerY: window.innerHeight / 2,
    watchRadius: Math.min(window.innerWidth, window.innerHeight) * 0.42,
    bezelWidth: 18,
    gridSize: 34,
    get playRadius() {
        return this.watchRadius - this.bezelWidth;
    }
};

// Puzzle grid state & coordinate tracking
const puzzleGrid = {
    cells: new Map(), // key: "gx,gy" -> { gx, gy, selected, enclosed }
    minGx: 0,
    maxGx: 0,
    minGy: 0,
    maxGy: 0,
    hoveredKey: null,
    isDragging: false,
    dragSelectState: true,
    selectedCount: 0,
    enclosedCount: 0
};

// Decorative gears inside the pocketwatch movement
const decorativeGears = [
    { xOffset: -0.35, yOffset: -0.25, radius: 0.28, teeth: 18, speed: 0.25, color: '#6b532c', spokeCount: 5 },
    { xOffset: 0.32, yOffset: -0.22, radius: 0.22, teeth: 14, speed: -0.32, color: '#5c4624', spokeCount: 4 },
    { xOffset: 0.0, yOffset: 0.34, radius: 0.32, teeth: 22, speed: 0.18, color: '#785e33', spokeCount: 6 },
    { xOffset: -0.42, yOffset: 0.28, radius: 0.16, teeth: 12, speed: -0.45, color: '#4d3a1e', spokeCount: 3 },
    { xOffset: 0.4, yOffset: 0.26, radius: 0.18, teeth: 13, speed: 0.38, color: '#634c28', spokeCount: 5 }
];

let lastTime = 0;
let elapsedTime = 0;

function resize() {
    const dpr = window.devicePixelRatio || 1;
    scene.width = window.innerWidth;
    scene.height = window.innerHeight;
    canvas.width = scene.width * dpr;
    canvas.height = scene.height * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    scene.centerX = scene.width / 2;
    scene.centerY = scene.height / 2;
    scene.watchRadius = Math.min(scene.width, scene.height) * 0.42;

    buildPuzzleGrid();
}

function cellKey(gx, gy) {
    return `${gx},${gy}`;
}

function gridToScreen(gx, gy) {
    return {
        x: scene.centerX + gx * scene.gridSize,
        y: scene.centerY + gy * scene.gridSize
    };
}

function screenToGrid(x, y) {
    return {
        gx: Math.round((x - scene.centerX) / scene.gridSize),
        gy: Math.round((y - scene.centerY) / scene.gridSize)
    };
}

function buildPuzzleGrid() {
    const previousSelected = new Set();
    for (const [key, cell] of puzzleGrid.cells) {
        if (cell.selected) previousSelected.add(key);
    }

    puzzleGrid.cells.clear();
    const maxRadius = scene.playRadius - scene.gridSize * 0.65;
    const range = Math.floor(maxRadius / scene.gridSize);

    puzzleGrid.minGx = -range;
    puzzleGrid.maxGx = range;
    puzzleGrid.minGy = -range;
    puzzleGrid.maxGy = range;

    for (let gy = -range; gy <= range; gy++) {
        for (let gx = -range; gx <= range; gx++) {
            const dist = Math.hypot(gx * scene.gridSize, gy * scene.gridSize);
            if (dist <= maxRadius) {
                const key = cellKey(gx, gy);
                puzzleGrid.cells.set(key, {
                    gx,
                    gy,
                    selected: previousSelected.has(key),
                    enclosed: false
                });
            }
        }
    }

    recalculateTerritory();
}

function recalculateTerritory() {
    let selectedCount = 0;
    for (const cell of puzzleGrid.cells.values()) {
        cell.enclosed = false;
        if (cell.selected) selectedCount++;
    }
    puzzleGrid.selectedCount = selectedCount;

    // Flood-fill from outside the playable grid to find all non-enclosed cells
    const visited = new Set();
    const queue = [];
    const dirs = [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1]
    ];

    for (const [key, cell] of puzzleGrid.cells) {
        if (cell.selected) continue;

        // If any 4-neighbor is outside the playable grid, this cell touches the exterior
        const touchesOutside = dirs.some(([dx, dy]) => !puzzleGrid.cells.has(cellKey(cell.gx + dx, cell.gy + dy)));
        if (touchesOutside) {
            visited.add(key);
            queue.push(cell);
        }
    }

    let head = 0;
    while (head < queue.length) {
        const current = queue[head++];
        for (const [dx, dy] of dirs) {
            const nKey = cellKey(current.gx + dx, current.gy + dy);
            if (visited.has(nKey)) continue;
            const neighbor = puzzleGrid.cells.get(nKey);
            if (neighbor && !neighbor.selected) {
                visited.add(nKey);
                queue.push(neighbor);
            }
        }
    }

    let enclosedCount = 0;
    for (const [key, cell] of puzzleGrid.cells) {
        if (!cell.selected && !visited.has(key)) {
            cell.enclosed = true;
            enclosedCount++;
        }
    }
    puzzleGrid.enclosedCount = enclosedCount;
}

function getPointerGridCell(e) {
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const { gx, gy } = screenToGrid(x, y);
    const key = cellKey(gx, gy);
    return puzzleGrid.cells.has(key) ? key : null;
}

canvas.addEventListener('pointerdown', (e) => {
    const key = getPointerGridCell(e);
    if (!key) return;
    const cell = puzzleGrid.cells.get(key);
    puzzleGrid.isDragging = true;
    puzzleGrid.dragSelectState = !cell.selected;
    cell.selected = puzzleGrid.dragSelectState;
    recalculateTerritory();
});

canvas.addEventListener('pointermove', (e) => {
    const key = getPointerGridCell(e);
    puzzleGrid.hoveredKey = key;

    if (puzzleGrid.isDragging && key) {
        const cell = puzzleGrid.cells.get(key);
        if (cell.selected !== puzzleGrid.dragSelectState) {
            cell.selected = puzzleGrid.dragSelectState;
            recalculateTerritory();
        }
    }
});

window.addEventListener('pointerup', () => {
    puzzleGrid.isDragging = false;
});

canvas.addEventListener('pointerleave', () => {
    puzzleGrid.hoveredKey = null;
});

window.addEventListener('resize', resize);
resize();

function drawBackground() {
    // Outer dark workbench background
    ctx.fillStyle = '#0e0c0a';
    ctx.fillRect(0, 0, scene.width, scene.height);
}

function drawPocketwatchCrown() {
    const cx = scene.centerX;
    const cy = scene.centerY - scene.watchRadius;

    ctx.save();
    // Stem
    ctx.fillStyle = '#8c6d3b';
    ctx.strokeStyle = '#c9a35e';
    ctx.lineWidth = 2;
    ctx.fillRect(cx - 12, cy - 26, 24, 28);
    ctx.strokeRect(cx - 12, cy - 26, 24, 28);

    // Crown bow/knob
    ctx.beginPath();
    ctx.roundRect(cx - 20, cy - 42, 40, 18, 6);
    ctx.fillStyle = '#b58d4c';
    ctx.fill();
    ctx.stroke();
    ctx.restore();
}

function drawGrid() {
    const gridSize = 32;
    const r = scene.playRadius;
    const startX = scene.centerX - r;
    const endX = scene.centerX + r;
    const startY = scene.centerY - r;
    const endY = scene.centerY + r;

    ctx.save();
    ctx.strokeStyle = 'rgba(212, 175, 55, 0.08)';
    ctx.lineWidth = 1;

    // Vertical lines
    for (let x = scene.centerX % gridSize; x <= endX; x += gridSize) {
        if (x < startX) continue;
        ctx.beginPath();
        ctx.moveTo(x, startY);
        ctx.lineTo(x, endY);
        ctx.stroke();
    }

    // Horizontal lines
    for (let y = scene.centerY % gridSize; y <= endY; y += gridSize) {
        if (y < startY) continue;
        ctx.beginPath();
        ctx.moveTo(startX, y);
        ctx.lineTo(endX, y);
        ctx.stroke();
    }

    // Subtle center crosshairs
    ctx.strokeStyle = 'rgba(212, 175, 55, 0.16)';
    ctx.beginPath();
    ctx.moveTo(scene.centerX - 18, scene.centerY);
    ctx.lineTo(scene.centerX + 18, scene.centerY);
    ctx.moveTo(scene.centerX, scene.centerY - 18);
    ctx.lineTo(scene.centerX, scene.centerY + 18);
    ctx.stroke();

    ctx.restore();
}

function drawGear(x, y, radius, teeth, angle, color, spokeCount) {
    const outerR = radius;
    const innerR = radius * 0.86;
    const rimR = radius * 0.68;
    const hubR = radius * 0.22;

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);

    // Gear teeth & outer body
    ctx.beginPath();
    const step = (Math.PI * 2) / teeth;
    for (let i = 0; i < teeth; i++) {
        const a0 = i * step;
        const a1 = a0 + step * 0.22;
        const a2 = a0 + step * 0.5;
        const a3 = a0 + step * 0.72;

        if (i === 0) {
            ctx.moveTo(Math.cos(a0) * innerR, Math.sin(a0) * innerR);
        } else {
            ctx.lineTo(Math.cos(a0) * innerR, Math.sin(a0) * innerR);
        }
        ctx.lineTo(Math.cos(a1) * outerR, Math.sin(a1) * outerR);
        ctx.lineTo(Math.cos(a2) * outerR, Math.sin(a2) * outerR);
        ctx.lineTo(Math.cos(a3) * innerR, Math.sin(a3) * innerR);
    }
    ctx.closePath();

    ctx.fillStyle = color;
    ctx.fill();
    ctx.strokeStyle = 'rgba(225, 190, 120, 0.25)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Cutout spokes
    ctx.globalCompositeOperation = 'destination-out';
    const spokeStep = (Math.PI * 2) / spokeCount;
    for (let i = 0; i < spokeCount; i++) {
        const aStart = i * spokeStep + 0.14;
        const aEnd = (i + 1) * spokeStep - 0.14;
        ctx.beginPath();
        ctx.arc(0, 0, rimR, aStart, aEnd);
        ctx.arc(0, 0, hubR * 1.35, aEnd, aStart, true);
        ctx.closePath();
        ctx.fill();
    }

    ctx.globalCompositeOperation = 'source-over';

    // Center hub & pinion
    ctx.beginPath();
    ctx.arc(0, 0, hubR, 0, Math.PI * 2);
    ctx.fillStyle = '#3b2d18';
    ctx.fill();
    ctx.strokeStyle = 'rgba(225, 190, 120, 0.35)';
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(0, 0, hubR * 0.38, 0, Math.PI * 2);
    ctx.fillStyle = '#c9a35e';
    ctx.fill();

    ctx.restore();
}

function drawDecorativeGears() {
    ctx.save();
    ctx.globalAlpha = 0.42;
    const baseR = scene.playRadius;

    for (const g of decorativeGears) {
        const gx = scene.centerX + g.xOffset * baseR;
        const gy = scene.centerY + g.yOffset * baseR;
        const gr = g.radius * baseR;
        drawGear(gx, gy, gr, g.teeth, elapsedTime * g.speed, g.color, g.spokeCount);
    }
    ctx.restore();
}

function drawWatchInterior() {
    const cx = scene.centerX;
    const cy = scene.centerY;
    const playR = scene.playRadius;

    // Clip to the circular game boundary
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, playR, 0, Math.PI * 2);
    ctx.clip();

    // Dark brass/slate watch plate
    const plateGrad = ctx.createRadialGradient(cx, cy, playR * 0.1, cx, cy, playR);
    plateGrad.addColorStop(0, '#1f1b16');
    plateGrad.addColorStop(1, '#120f0c');
    ctx.fillStyle = plateGrad;
    ctx.fillRect(cx - playR, cy - playR, playR * 2, playR * 2);

    drawGrid();
    drawDecorativeGears();
    drawPuzzleGrid();

    ctx.restore();
}

function drawPuzzleGrid() {
    const size = scene.gridSize;
    const half = size * 0.44;

    ctx.save();
    for (const [key, cell] of puzzleGrid.cells) {
        const { x, y } = gridToScreen(cell.gx, cell.gy);

        // Base cell slot
        ctx.fillStyle = 'rgba(255, 255, 255, 0.02)';
        ctx.strokeStyle = 'rgba(212, 175, 55, 0.14)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.roundRect(x - half, y - half, half * 2, half * 2, 4);
        ctx.fill();
        ctx.stroke();

        // Enclosed territory fill
        if (cell.enclosed) {
            ctx.fillStyle = 'rgba(72, 199, 142, 0.32)';
            ctx.strokeStyle = 'rgba(72, 199, 142, 0.75)';
            ctx.lineWidth = 1.5;
            ctx.fill();
            ctx.stroke();
        }

        // Player-selected boundary cell
        if (cell.selected) {
            ctx.fillStyle = 'rgba(212, 175, 55, 0.78)';
            ctx.strokeStyle = '#f3d474';
            ctx.lineWidth = 1.5;
            ctx.fill();
            ctx.stroke();
        }

        // Hover highlight
        if (key === puzzleGrid.hoveredKey) {
            ctx.strokeStyle = '#ffffff';
            ctx.lineWidth = 2;
            ctx.stroke();
        }
    }
    ctx.restore();
}

function drawHUD() {
    ctx.save();
    ctx.font = '13px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.fillStyle = 'rgba(243, 212, 116, 0.9)';
    ctx.textBaseline = 'top';

    let coordText = 'Coord: (-, -)';
    if (puzzleGrid.hoveredKey) {
        const hovered = puzzleGrid.cells.get(puzzleGrid.hoveredKey);
        if (hovered) {
            coordText = `Coord: (${hovered.gx}, ${hovered.gy})`;
        }
    }

    const lines = [
        coordText,
        `Selected: ${puzzleGrid.selectedCount}`,
        `Enclosed: ${puzzleGrid.enclosedCount}`
    ];

    lines.forEach((line, idx) => {
        ctx.fillText(line, 20, 20 + idx * 20);
    });
    ctx.restore();
}

function drawGameBoundaries() {
    const cx = scene.centerX;
    const cy = scene.centerY;
    const outerR = scene.watchRadius;
    const innerR = scene.playRadius;

    ctx.save();

    // Outer brass bezel ring
    ctx.beginPath();
    ctx.arc(cx, cy, outerR, 0, Math.PI * 2);
    ctx.arc(cx, cy, innerR, 0, Math.PI * 2, true);
    const bezelGrad = ctx.createLinearGradient(cx - outerR, cy - outerR, cx + outerR, cy + outerR);
    bezelGrad.addColorStop(0, '#d4af37');
    bezelGrad.addColorStop(0.5, '#8c6d3b');
    bezelGrad.addColorStop(1, '#c9a35e');
    ctx.fillStyle = bezelGrad;
    ctx.fill();

    // Inner boundary highlight
    ctx.beginPath();
    ctx.arc(cx, cy, innerR, 0, Math.PI * 2);
    ctx.strokeStyle = '#e5c158';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Outer case rim
    ctx.beginPath();
    ctx.arc(cx, cy, outerR, 0, Math.PI * 2);
    ctx.strokeStyle = '#4a3819';
    ctx.lineWidth = 3;
    ctx.stroke();

    // 12-hour tick marks along the inner boundary
    for (let i = 0; i < 12; i++) {
        const angle = (i * Math.PI) / 6;
        const x1 = cx + Math.cos(angle) * (innerR + 2);
        const y1 = cy + Math.sin(angle) * (innerR + 2);
        const x2 = cx + Math.cos(angle) * (outerR - 3);
        const y2 = cy + Math.sin(angle) * (outerR - 3);

        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.strokeStyle = 'rgba(30, 22, 12, 0.65)';
        ctx.lineWidth = i % 3 === 0 ? 3 : 1.5;
        ctx.stroke();
    }

    ctx.restore();
}

function update(dt) {
    elapsedTime += dt;
}

function draw() {
    drawBackground();
    drawPocketwatchCrown();
    drawWatchInterior();
    drawGameBoundaries();
    drawHUD();
}

function loop(timestamp) {
    const dt = lastTime ? (timestamp - lastTime) / 1000 : 0;
    lastTime = timestamp;

    update(dt);
    draw();
    requestAnimationFrame(loop);
}

requestAnimationFrame(loop);
