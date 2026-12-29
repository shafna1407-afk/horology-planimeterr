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

// Custom state system for calculating grid cells enclosed by the traced boundary
const territoryState = {
    boundaryKeys: new Set(),
    enclosedKeys: new Set(),
    totalPlayable: 0,
    coveragePercent: 0,

    setBoundary(key, active) {
        if (active) {
            this.boundaryKeys.add(key);
        } else {
            this.boundaryKeys.delete(key);
        }
    },

    clear() {
        this.boundaryKeys.clear();
        this.enclosedKeys.clear();
        this.coveragePercent = 0;
    },

    compute(cellsMap) {
        this.enclosedKeys.clear();
        this.totalPlayable = cellsMap.size;

        const visited = new Set();
        const queue = [];
        const dirs = [
            [1, 0],
            [-1, 0],
            [0, 1],
            [0, -1]
        ];

        for (const [key, cell] of cellsMap) {
            cell.enclosed = false;
            if (cell.selected) continue;

            const touchesOutside = dirs.some(([dx, dy]) => !cellsMap.has(cellKey(cell.gx + dx, cell.gy + dy)));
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
                const neighbor = cellsMap.get(nKey);
                if (neighbor && !neighbor.selected) {
                    visited.add(nKey);
                    queue.push(neighbor);
                }
            }
        }

        for (const [key, cell] of cellsMap) {
            if (!cell.selected && !visited.has(key)) {
                cell.enclosed = true;
                this.enclosedKeys.add(key);
            }
        }

        this.coveragePercent = this.totalPlayable > 0
            ? Math.round((this.enclosedKeys.size / this.totalPlayable) * 100)
            : 0;

        return this.getSnapshot();
    },

    getSnapshot() {
        return {
            boundaryCount: this.boundaryKeys.size,
            enclosedCount: this.enclosedKeys.size,
            totalPlayable: this.totalPlayable,
            coveragePercent: this.coveragePercent
        };
    }
};

// Puzzle definitions with target territory values
const puzzles = [
    { name: 'Level 1: Two-Node Planimeter', targetArea: 12, hazards: [] },
    {
        name: 'Level 2: Balance Wheel',
        targetArea: 24,
        hazards: [
            { orbitRadius: 0.48, speed: 0.85, angle: 0, size: 16 }
        ]
    },
    {
        name: 'Level 3: Tourbillon',
        targetArea: 36,
        hazards: [
            { orbitRadius: 0.42, speed: 1.0, angle: 0, size: 16 },
            { orbitRadius: 0.65, speed: -0.75, angle: Math.PI, size: 18 }
        ]
    }
];
let currentPuzzleIndex = 0;
let gameState = 'start'; // 'start' | 'playing' | 'win' | 'lose'

const levelComplete = {
    active: false,
    timer: 0,
    duration: 1.6
};

const gameOver = {
    active: false,
    reason: ''
};

function triggerLose(reason) {
    if (gameOver.active || levelComplete.active || gameState !== 'playing') return;
    gameOver.active = true;
    gameOver.reason = reason;
    gameState = 'lose';
    planimeter.tracer.isDragging = false;
}

function retryLevel() {
    gameOver.active = false;
    gameOver.reason = '';
    levelComplete.active = false;
    levelComplete.timer = 0;
    gameState = 'playing';
    for (const cell of puzzleGrid.cells.values()) {
        cell.selected = false;
    }
    planimeter.trail = [];
    planimeter.lastTracedKey = null;
    planimeter.tracer.slipFlash = 0;
    planimeter.initialized = false;
    updatePlanimeterLayout();
    buildPuzzleGrid();
}

const restartBtn = document.getElementById('restart-btn');
if (restartBtn) {
    restartBtn.addEventListener('click', () => {
        if (gameState === 'win') currentPuzzleIndex = 0;
        retryLevel();
    });
}

function getCurrentPuzzle() {
    return puzzles[currentPuzzleIndex];
}

function getAttemptStatus(enclosedCount, targetArea) {
    if (enclosedCount === 0) return 'idle';
    if (enclosedCount === targetArea) return 'exact';
    return enclosedCount > targetArea ? 'over' : 'under';
}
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

// Escapement pallet planimeter state
const planimeter = {
    wheel: { x: 0, y: 0, radius: 26, angle: 0, teeth: 15 },
    nodeA: { x: 0, y: 0, radius: 8 },
    nodeB: { x: 0, y: 0, radius: 8 },
    nodeC: { x: 0, y: 0, radius: 7 },
    tracer: { x: 0, y: 0, targetX: 0, targetY: 0, radius: 11, isDragging: false, hovered: false, slipFlash: 0 },
    arm1Length: 110,
    arm2Length: 110,
    trail: [],
    lastTracedKey: null,
    initialized: false
};

const keysPressed = new Set();

// Decorative gears inside the pocketwatch movement
const decorativeGears = [
    { xOffset: -0.35, yOffset: -0.25, radius: 0.28, teeth: 18, speed: 0.25, color: '#6b532c', spokeCount: 5 },
    { xOffset: 0.32, yOffset: -0.22, radius: 0.22, teeth: 14, speed: -0.32, color: '#5c4624', spokeCount: 4 },
    { xOffset: 0.0, yOffset: 0.34, radius: 0.32, teeth: 22, speed: 0.18, color: '#785e33', spokeCount: 6 },
    { xOffset: -0.42, yOffset: 0.28, radius: 0.16, teeth: 12, speed: -0.45, color: '#4d3a1e', spokeCount: 3 },
    { xOffset: 0.4, yOffset: 0.26, radius: 0.18, teeth: 13, speed: 0.38, color: '#634c28', spokeCount: 5 }
];

// Connected gears that transfer movement between neighboring puzzle rings
const connectedGears = [
    { xOffset: -0.24, yOffset: -0.58, radius: 0.13, teeth: 14, angle: 0, color: '#9e7a3e', spokeCount: 4 },
    { xOffset: -0.46, yOffset: -0.34, radius: 0.15, teeth: 16, angle: 0, color: '#b58d4c', spokeCount: 5 },
    { xOffset: -0.52, yOffset: 0.02, radius: 0.14, teeth: 15, angle: 0, color: '#8c6d3b', spokeCount: 5 },
    { xOffset: 0.24, yOffset: -0.58, radius: 0.13, teeth: 14, angle: 0, color: '#9e7a3e', spokeCount: 4 },
    { xOffset: 0.46, yOffset: -0.34, radius: 0.15, teeth: 16, angle: 0, color: '#b58d4c', spokeCount: 5 }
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

    updatePlanimeterLayout();
    buildPuzzleGrid();
}

function updatePlanimeterLayout() {
    const r = scene.playRadius;
    planimeter.wheel.x = scene.centerX;
    planimeter.wheel.y = scene.centerY - r + 32;
    planimeter.wheel.radius = Math.max(20, r * 0.085);

    // Node A: escapement pallet pivot just below the boundary wheel
    planimeter.nodeA.x = planimeter.wheel.x;
    planimeter.nodeA.y = planimeter.wheel.y + planimeter.wheel.radius + 22;

    planimeter.arm1Length = r * 0.55;
    planimeter.arm2Length = r * 0.55;

    if (!planimeter.initialized) {
        planimeter.tracer.x = scene.centerX + r * 0.28;
        planimeter.tracer.y = scene.centerY + r * 0.1;
        planimeter.tracer.targetX = planimeter.tracer.x;
        planimeter.tracer.targetY = planimeter.tracer.y;
        planimeter.initialized = true;
    }

    solvePlanimeterLinkage();
}

function solvePlanimeterLinkage() {
    const ax = planimeter.nodeA.x;
    const ay = planimeter.nodeA.y;
    let tx = planimeter.tracer.x;
    let ty = planimeter.tracer.y;

    // Constrain tracer within playRadius
    const maxTracerR = scene.playRadius - planimeter.tracer.radius - 4;
    const distFromCenter = Math.hypot(tx - scene.centerX, ty - scene.centerY);
    if (distFromCenter > maxTracerR && distFromCenter > 0) {
        const scale = maxTracerR / distFromCenter;
        tx = scene.centerX + (tx - scene.centerX) * scale;
        ty = scene.centerY + (ty - scene.centerY) * scale;
        planimeter.tracer.x = tx;
        planimeter.tracer.y = ty;
    }

    const dx = tx - ax;
    const dy = ty - ay;
    const d = Math.max(1, Math.min(Math.hypot(dx, dy), planimeter.arm1Length + planimeter.arm2Length - 2));
    const l1 = planimeter.arm1Length;
    const l2 = planimeter.arm2Length;

    const baseAngle = Math.atan2(dy, dx);
    const cosAngle = Math.max(-1, Math.min(1, (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d)));
    const offsetAngle = Math.acos(cosAngle);

    // Position Node B at the articulated elbow
    planimeter.nodeB.x = ax + Math.cos(baseAngle - offsetAngle) * l1;
    planimeter.nodeB.y = ay + Math.sin(baseAngle - offsetAngle) * l1;

    // Position Node C as a compound mid-pallet node between Node B and Tracer
    planimeter.nodeC.x = (planimeter.nodeB.x + tx) * 0.5 + Math.cos(baseAngle + Math.PI / 2) * 14;
    planimeter.nodeC.y = (planimeter.nodeB.y + ty) * 0.5 + Math.sin(baseAngle + Math.PI / 2) * 14;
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
            if (dist > maxRadius) continue;

            // Level 2+ uses a more complex ringed layout with a central jewel arbor cutout
            if (currentPuzzleIndex >= 1 && dist < scene.gridSize * 1.4) {
                continue;
            }

            const key = cellKey(gx, gy);
            puzzleGrid.cells.set(key, {
                gx,
                gy,
                selected: previousSelected.has(key),
                enclosed: false
            });
        }
    }

    recalculateTerritory();
}

function recalculateTerritory() {
    territoryState.boundaryKeys.clear();
    for (const [key, cell] of puzzleGrid.cells) {
        if (cell.selected) {
            territoryState.setBoundary(key, true);
        }
    }

    const snapshot = territoryState.compute(puzzleGrid.cells);
    puzzleGrid.selectedCount = snapshot.boundaryCount;
    puzzleGrid.enclosedCount = snapshot.enclosedCount;

    const puzzle = getCurrentPuzzle();
    if (snapshot.enclosedCount === puzzle.targetArea && !levelComplete.active) {
        levelComplete.active = true;
        levelComplete.timer = 0;
    }
}

function advanceToNextLevel() {
    if (currentPuzzleIndex >= puzzles.length - 1) {
        levelComplete.active = false;
        gameState = 'win';
        return;
    }
    currentPuzzleIndex++;
    for (const cell of puzzleGrid.cells.values()) {
        cell.selected = false;
    }
    planimeter.trail = [];
    planimeter.lastTracedKey = null;
    levelComplete.active = false;
    levelComplete.timer = 0;
    gameState = 'playing';
    buildPuzzleGrid();
}

function getPointerGridCell(e) {
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const { gx, gy } = screenToGrid(x, y);
    const key = cellKey(gx, gy);
    return puzzleGrid.cells.has(key) ? key : null;
}

function getPointerPos(e) {
    const rect = canvas.getBoundingClientRect();
    return {
        x: e.clientX - rect.left,
        y: e.clientY - rect.top
    };
}

function isNearTracer(x, y) {
    return Math.hypot(x - planimeter.tracer.x, y - planimeter.tracer.y) <= planimeter.tracer.radius + 8;
}

function getClickedConnectedGear(x, y) {
    const baseR = scene.playRadius;
    for (let i = 0; i < connectedGears.length; i++) {
        const g = connectedGears[i];
        const gx = scene.centerX + g.xOffset * baseR;
        const gy = scene.centerY + g.yOffset * baseR;
        const gr = g.radius * baseR;
        if (Math.hypot(x - gx, y - gy) <= gr) {
            return i;
        }
    }
    return -1;
}

function rotatePuzzleRing(minDist, maxDist, clockwise) {
    const updates = [];
    for (const cell of puzzleGrid.cells.values()) {
        const dist = Math.hypot(cell.gx, cell.gy);
        if (dist >= minDist && dist <= maxDist) {
            const targetGx = clockwise ? -cell.gy : cell.gy;
            const targetGy = clockwise ? cell.gx : -cell.gx;
            const targetKey = cellKey(targetGx, targetGy);
            if (puzzleGrid.cells.has(targetKey)) {
                updates.push({ key: targetKey, selected: cell.selected });
            }
        }
    }
    for (const u of updates) {
        puzzleGrid.cells.get(u.key).selected = u.selected;
    }
    recalculateTerritory();
}

canvas.addEventListener('pointerdown', (e) => {
    if (gameState === 'start') {
        gameState = 'playing';
        return;
    }
    if (gameState !== 'playing') return;

    const pos = getPointerPos(e);
    if (isNearTracer(pos.x, pos.y)) {
        planimeter.tracer.isDragging = true;
        return;
    }

    const gearIdx = getClickedConnectedGear(pos.x, pos.y);
    if (gearIdx !== -1) {
        const clockwise = gearIdx < 3;
        const impulse = clockwise ? 0.6 : -0.6;
        connectedGears[gearIdx].angle += impulse;
        // Couple neighboring gears and shift connected puzzle rings
        if (gearIdx < 3) {
            for (let i = 0; i < 3; i++) {
                if (i !== gearIdx) connectedGears[i].angle -= impulse * 0.8;
            }
            rotatePuzzleRing(1.5, 3.2, true);
        } else {
            for (let i = 3; i < connectedGears.length; i++) {
                if (i !== gearIdx) connectedGears[i].angle -= impulse * 0.8;
            }
            rotatePuzzleRing(3.2, 6.0, false);
        }
        return;
    }

    const key = getPointerGridCell(e);
    if (!key) return;
    const cell = puzzleGrid.cells.get(key);
    puzzleGrid.isDragging = true;
    puzzleGrid.dragSelectState = !cell.selected;
    cell.selected = puzzleGrid.dragSelectState;
    recalculateTerritory();
});

canvas.addEventListener('pointermove', (e) => {
    const pos = getPointerPos(e);
    planimeter.tracer.hovered = isNearTracer(pos.x, pos.y);

    if (planimeter.tracer.isDragging) {
        planimeter.tracer.targetX = pos.x;
        planimeter.tracer.targetY = pos.y;
        return;
    }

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
    planimeter.tracer.isDragging = false;
});

canvas.addEventListener('pointerleave', () => {
    puzzleGrid.hoveredKey = null;
});

window.addEventListener('keydown', (e) => {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
        e.preventDefault();
    }
    keysPressed.add(e.code);

    if (e.code === 'Space') {
        if (gameState === 'start') {
            gameState = 'playing';
            return;
        }
        const { gx, gy } = screenToGrid(planimeter.tracer.x, planimeter.tracer.y);
        const key = cellKey(gx, gy);
        const cell = puzzleGrid.cells.get(key);
        if (cell) {
            cell.selected = !cell.selected;
            recalculateTerritory();
        }
    }

    if (e.code === 'KeyC') {
        for (const cell of puzzleGrid.cells.values()) {
            cell.selected = false;
        }
        planimeter.trail = [];
        planimeter.lastTracedKey = null;
        recalculateTerritory();
    }

    if (e.code === 'KeyN') {
        advanceToNextLevel();
    }

    if (e.code === 'KeyR') {
        if (gameState === 'win') currentPuzzleIndex = 0;
        retryLevel();
    }
});

window.addEventListener('keyup', (e) => {
    keysPressed.delete(e.code);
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

function drawConnectedGears() {
    ctx.save();
    ctx.globalAlpha = 0.78;
    const baseR = scene.playRadius;

    for (const g of connectedGears) {
        const gx = scene.centerX + g.xOffset * baseR;
        const gy = scene.centerY + g.yOffset * baseR;
        const gr = g.radius * baseR;
        drawGear(gx, gy, gr, g.teeth, g.angle, g.color, g.spokeCount);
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
    drawConnectedGears();
    drawPuzzleGrid();
    drawMainspringHazards();
    drawPlanimeter();

    ctx.restore();
}

function drawMainspringHazards() {
    const hazards = getCurrentPuzzle().hazards;
    if (!hazards || hazards.length === 0) return;

    ctx.save();
    for (const h of hazards) {
        const hx = scene.centerX + Math.cos(h.angle) * h.orbitRadius * scene.playRadius;
        const hy = scene.centerY + Math.sin(h.angle) * h.orbitRadius * scene.playRadius;

        // Warning halo
        ctx.beginPath();
        ctx.arc(hx, hy, h.size + 4, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(231, 76, 60, 0.18)';
        ctx.fill();

        // Spiral mainspring coil
        ctx.beginPath();
        const turns = 2.5;
        const steps = 28;
        for (let i = 0; i <= steps; i++) {
            const t = i / steps;
            const a = h.angle * 2 + t * Math.PI * 2 * turns;
            const r = t * h.size;
            const px = hx + Math.cos(a) * r;
            const py = hy + Math.sin(a) * r;
            if (i === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
        }
        ctx.strokeStyle = '#e74c3c';
        ctx.lineWidth = 2.5;
        ctx.stroke();
    }
    ctx.restore();
}

function drawPuzzleGrid() {
    const size = scene.gridSize;
    const half = size * 0.44;
    const puzzle = getCurrentPuzzle();
    const status = getAttemptStatus(puzzleGrid.enclosedCount, puzzle.targetArea);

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

        // Enclosed territory fill with feedback color
        if (cell.enclosed) {
            if (status === 'exact') {
                ctx.fillStyle = 'rgba(72, 199, 142, 0.42)';
                ctx.strokeStyle = '#48c78e';
            } else if (status === 'over') {
                ctx.fillStyle = 'rgba(231, 76, 60, 0.34)';
                ctx.strokeStyle = '#e74c3c';
            } else {
                ctx.fillStyle = 'rgba(243, 156, 18, 0.28)';
                ctx.strokeStyle = '#f39c12';
            }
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

function drawPlanimeter() {
    const { wheel, nodeA, nodeB, nodeC, tracer, trail } = planimeter;
    const isMultiNode = currentPuzzleIndex >= 1;

    ctx.save();

    // 0. Traced path line
    if (trail.length > 1) {
        ctx.beginPath();
        trail.forEach((pt, idx) => {
            const { x, y } = gridToScreen(pt.gx, pt.gy);
            if (idx === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
        });
        ctx.strokeStyle = 'rgba(243, 212, 116, 0.55)';
        ctx.lineWidth = 3;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.stroke();
    }

    // 1. Boundary escapement wheel
    drawGear(wheel.x, wheel.y, wheel.radius, wheel.teeth, wheel.angle, '#b58d4c', 5);

    // 2. Connection lines (linkage arms: wheel -> nodeA -> nodeB -> tracer)
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Wheel to Node A (pallet stem)
    ctx.beginPath();
    ctx.moveTo(wheel.x, wheel.y);
    ctx.lineTo(nodeA.x, nodeA.y);
    ctx.strokeStyle = '#d4af37';
    ctx.lineWidth = 4;
    ctx.stroke();

    // Node A to Node B, and Node B (via Node C in Level 2+) to Tracer
    ctx.beginPath();
    ctx.moveTo(nodeA.x, nodeA.y);
    ctx.lineTo(nodeB.x, nodeB.y);
    if (isMultiNode) {
        ctx.lineTo(nodeC.x, nodeC.y);
    }
    ctx.lineTo(tracer.x, tracer.y);
    ctx.strokeStyle = '#c9a35e';
    ctx.lineWidth = 5;
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(nodeA.x, nodeA.y);
    ctx.lineTo(nodeB.x, nodeB.y);
    if (isMultiNode) {
        ctx.lineTo(nodeC.x, nodeC.y);
    }
    ctx.lineTo(tracer.x, tracer.y);
    ctx.strokeStyle = '#f3d474';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Pivot nodes (jewel-bearing pivots)
    const activeNodes = isMultiNode ? [nodeA, nodeB, nodeC] : [nodeA, nodeB];
    for (const node of activeNodes) {
        ctx.beginPath();
        ctx.arc(node.x, node.y, node.radius, 0, Math.PI * 2);
        ctx.fillStyle = '#3b2d18';
        ctx.fill();
        ctx.strokeStyle = '#f3d474';
        ctx.lineWidth = 2;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(node.x, node.y, node.radius * 0.45, 0, Math.PI * 2);
        ctx.fillStyle = '#c0392b';
        ctx.fill();
    }

    // 4. Movable tracing point (stylus)
    if (tracer.slipFlash > 0) {
        ctx.beginPath();
        ctx.arc(tracer.x, tracer.y, tracer.radius + 8, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(231, 76, 60, ${Math.min(1, tracer.slipFlash * 2)})`;
        ctx.lineWidth = 3;
        ctx.stroke();
    }

    ctx.beginPath();
    ctx.arc(tracer.x, tracer.y, tracer.radius, 0, Math.PI * 2);
    ctx.fillStyle = tracer.isDragging ? '#48c78e' : tracer.hovered ? '#f3d474' : '#d4af37';
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(tracer.x, tracer.y, 3, 0, Math.PI * 2);
    ctx.fillStyle = '#120f0c';
    ctx.fill();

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

    const snapshot = territoryState.getSnapshot();
    const puzzle = getCurrentPuzzle();
    const status = getAttemptStatus(snapshot.enclosedCount, puzzle.targetArea);
    const diff = snapshot.enclosedCount - puzzle.targetArea;
    const levelsRemaining = puzzles.length - 1 - currentPuzzleIndex;

    const enclosedColor = status === 'exact'
        ? '#48c78e'
        : status === 'over'
            ? '#e74c3c'
            : status === 'under'
                ? '#f39c12'
                : 'rgba(243, 212, 116, 0.9)';

    let statusMessage = 'Trace a closed loop around the target area';
    if (gameState === 'start') statusMessage = 'Press SPACE or Click to begin';
    else if (gameState === 'win') statusMessage = 'All horological challenges solved!';
    else if (gameState === 'lose') statusMessage = `Failed: ${gameOver.reason}`;
    else if (status === 'exact') statusMessage = 'EXACT MATCH! Advancing...';
    else if (status === 'over') statusMessage = `INCORRECT: ${diff} cells over target (Press C to clear)`;
    else if (status === 'under') statusMessage = `INCORRECT: ${Math.abs(diff)} more cells needed`;

    const lines = [
        { text: `Level ${currentPuzzleIndex + 1}/${puzzles.length}: ${puzzle.name.replace(/^Level \d+:\s*/, '')}`, color: 'rgba(243, 212, 116, 0.95)' },
        { text: `Status: ${gameState.toUpperCase()}`, color: gameState === 'lose' ? '#e74c3c' : gameState === 'win' ? '#48c78e' : '#f3d474' },
        { text: `Target Area: ${puzzle.targetArea} cells`, color: 'rgba(243, 212, 116, 0.95)' },
        {
            text: `Enclosed Area: ${snapshot.enclosedCount} / ${puzzle.targetArea} (${snapshot.coveragePercent}%)`,
            color: enclosedColor
        },
        { text: `Remaining: ${levelsRemaining} level(s) | Hazards: ${puzzle.hazards.length === 0 ? 'None' : puzzle.hazards.length}`, color: 'rgba(243, 212, 116, 0.78)' },
        { text: `Message: ${statusMessage}`, color: enclosedColor },
        { text: coordText, color: 'rgba(243, 212, 116, 0.65)' }
    ];

    lines.forEach((line, idx) => {
        ctx.fillStyle = line.color;
        ctx.fillText(line.text, 20, 20 + idx * 20);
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

    if (gameState !== 'playing') {
        return;
    }

    if (levelComplete.active) {
        levelComplete.timer += dt;
        if (levelComplete.timer >= levelComplete.duration) {
            advanceToNextLevel();
        }
        return;
    }

    // Keyboard movement for the tracing mechanism
    let moveX = 0;
    let moveY = 0;
    if (keysPressed.has('ArrowLeft') || keysPressed.has('KeyA')) moveX -= 1;
    if (keysPressed.has('ArrowRight') || keysPressed.has('KeyD')) moveX += 1;
    if (keysPressed.has('ArrowUp') || keysPressed.has('KeyW')) moveY -= 1;
    if (keysPressed.has('ArrowDown') || keysPressed.has('KeyS')) moveY += 1;

    if (moveX !== 0 || moveY !== 0) {
        const len = Math.hypot(moveX, moveY);
        const speed = 260;
        planimeter.tracer.targetX += (moveX / len) * speed * dt;
        planimeter.tracer.targetY += (moveY / len) * speed * dt;

        // Clamp target within playRadius
        const maxR = scene.playRadius - planimeter.tracer.radius - 4;
        const dist = Math.hypot(planimeter.tracer.targetX - scene.centerX, planimeter.tracer.targetY - scene.centerY);
        if (dist > maxR && dist > 0) {
            const scale = maxR / dist;
            planimeter.tracer.targetX = scene.centerX + (planimeter.tracer.targetX - scene.centerX) * scale;
            planimeter.tracer.targetY = scene.centerY + (planimeter.tracer.targetY - scene.centerY) * scale;
        }
    }

    // Smoothly interpolate tracer toward target position
    const prevAngle = Math.atan2(planimeter.tracer.y - planimeter.nodeA.y, planimeter.tracer.x - planimeter.nodeA.x);
    const smoothing = 1 - Math.exp(-18 * dt);
    planimeter.tracer.x += (planimeter.tracer.targetX - planimeter.tracer.x) * smoothing;
    planimeter.tracer.y += (planimeter.tracer.targetY - planimeter.tracer.y) * smoothing;

    solvePlanimeterLinkage();

    const newAngle = Math.atan2(planimeter.tracer.y - planimeter.nodeA.y, planimeter.tracer.x - planimeter.nodeA.x);
    let delta = newAngle - prevAngle;
    if (delta > Math.PI) delta -= Math.PI * 2;
    if (delta < -Math.PI) delta += Math.PI * 2;
    const wheelDelta = delta * 2.5;
    planimeter.wheel.angle += wheelDelta;

    // Transfer movement through connected gears across neighboring puzzle rings
    if (wheelDelta !== 0) {
        // Left gear train: wheel -> gear 0 -> gear 1 -> gear 2
        let prevTeeth = planimeter.wheel.teeth;
        let currentDelta = wheelDelta;
        for (let i = 0; i < 3; i++) {
            const g = connectedGears[i];
            currentDelta = -currentDelta * (prevTeeth / g.teeth);
            g.angle += currentDelta;
            prevTeeth = g.teeth;
        }

        // Right gear train: wheel -> gear 3 -> gear 4
        prevTeeth = planimeter.wheel.teeth;
        currentDelta = wheelDelta;
        for (let i = 3; i < connectedGears.length; i++) {
            const g = connectedGears[i];
            currentDelta = -currentDelta * (prevTeeth / g.teeth);
            g.angle += currentDelta;
            prevTeeth = g.teeth;
        }
    }

    // Core tracing mechanic: trace path across grid cells to enclose territory
    const { gx, gy } = screenToGrid(planimeter.tracer.x, planimeter.tracer.y);
    const key = cellKey(gx, gy);
    if (key !== planimeter.lastTracedKey) {
        const cell = puzzleGrid.cells.get(key);
        if (cell) {
            planimeter.lastTracedKey = key;
            planimeter.trail.push({ gx: cell.gx, gy: cell.gy });
            if (!cell.selected) {
                cell.selected = true;
                recalculateTerritory();
            }
        }
    }

    // Update slipping mainspring coil hazards & check interference
    const hazards = getCurrentPuzzle().hazards;
    for (const h of hazards) {
        h.angle += h.speed * dt;
        const hx = scene.centerX + Math.cos(h.angle) * h.orbitRadius * scene.playRadius;
        const hy = scene.centerY + Math.sin(h.angle) * h.orbitRadius * scene.playRadius;

        // Disrupt any traced cell under the slipping coil
        const hGrid = screenToGrid(hx, hy);
        const hKey = cellKey(hGrid.gx, hGrid.gy);
        const hCell = puzzleGrid.cells.get(hKey);
        if (hCell && hCell.selected) {
            hCell.selected = false;
            recalculateTerritory();
        }

        // Collision: Planimeter vs. Mainspring Hazard
        const dx = planimeter.tracer.x - hx;
        const dy = planimeter.tracer.y - hy;
        const dist = Math.hypot(dx, dy);
        if (dist < h.size + planimeter.tracer.radius * 0.85) {
            planimeter.tracer.slipFlash = 0.45;
            triggerLose('Mainspring Coil Impact!');
            return;
        }
    }

    // Collision: Planimeter vs. Connected Gear Hubs
    const baseR = scene.playRadius;
    for (const g of connectedGears) {
        const gx = scene.centerX + g.xOffset * baseR;
        const gy = scene.centerY + g.yOffset * baseR;
        const hubR = g.radius * baseR * 0.35;
        if (Math.hypot(planimeter.tracer.x - gx, planimeter.tracer.y - gy) < hubR + planimeter.tracer.radius) {
            triggerLose('Gear Pinion Jam!');
            return;
        }
    }

    // Collision: Planimeter vs. Outer Watch Boundary
    const distFromCenter = Math.hypot(planimeter.tracer.x - scene.centerX, planimeter.tracer.y - scene.centerY);
    if (distFromCenter >= scene.playRadius - planimeter.tracer.radius - 1) {
        triggerLose('Watch Bezel Collision!');
        return;
    }

    if (planimeter.tracer.slipFlash > 0) {
        planimeter.tracer.slipFlash = Math.max(0, planimeter.tracer.slipFlash - dt);
    }
}

function drawSuccessOverlay() {
    if (!levelComplete.active) return;

    const cx = scene.centerX;
    const cy = scene.centerY;
    const puzzle = getCurrentPuzzle();
    const nextPuzzle = puzzles[(currentPuzzleIndex + 1) % puzzles.length];
    const progress = Math.min(1, levelComplete.timer / levelComplete.duration);

    ctx.save();
    ctx.fillStyle = 'rgba(14, 12, 10, 0.78)';
    ctx.strokeStyle = '#48c78e';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(cx - 170, cy - 52, 340, 104, 12);
    ctx.fill();
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 18px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.fillStyle = '#48c78e';
    ctx.fillText(`${puzzle.name.split(':')[0].toUpperCase()} COMPLETE!`, cx, cy - 18);

    ctx.font = '13px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.fillStyle = '#f3d474';
    ctx.fillText(`Advancing to ${nextPuzzle.name}...`, cx, cy + 10);

    // Progress bar
    ctx.fillStyle = 'rgba(72, 199, 142, 0.25)';
    ctx.fillRect(cx - 120, cy + 30, 240, 6);
    ctx.fillStyle = '#48c78e';
    ctx.fillRect(cx - 120, cy + 30, 240 * progress, 6);
    ctx.restore();
}

function drawLoseOverlay() {
    if (!gameOver.active) return;

    const cx = scene.centerX;
    const cy = scene.centerY;

    ctx.save();
    ctx.fillStyle = 'rgba(14, 12, 10, 0.84)';
    ctx.strokeStyle = '#e74c3c';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(cx - 175, cy - 52, 350, 104, 12);
    ctx.fill();
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 18px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.fillStyle = '#e74c3c';
    ctx.fillText('MOVEMENT JAMMED!', cx, cy - 20);

    ctx.font = '13px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.fillStyle = '#f3d474';
    ctx.fillText(gameOver.reason, cx, cy + 6);

    ctx.fillStyle = 'rgba(255, 255, 255, 0.8)';
    ctx.fillText('Press R to retry level', cx, cy + 30);
    ctx.restore();
}

function drawStartOverlay() {
    if (gameState !== 'start') return;

    const cx = scene.centerX;
    const cy = scene.centerY;

    ctx.save();
    ctx.fillStyle = 'rgba(14, 12, 10, 0.82)';
    ctx.strokeStyle = '#d4af37';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(cx - 185, cy - 55, 370, 110, 12);
    ctx.fill();
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 18px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.fillStyle = '#f3d474';
    ctx.fillText('HOROLOGY PLANIMETER', cx, cy - 20);

    ctx.font = '13px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.fillText('Trace the boundary to match Target Area', cx, cy + 6);
    ctx.fillStyle = '#48c78e';
    ctx.fillText('Click or Press SPACE to Start', cx, cy + 30);
    ctx.restore();
}

function drawWinOverlay() {
    if (gameState !== 'win') return;

    const cx = scene.centerX;
    const cy = scene.centerY;

    ctx.save();
    ctx.fillStyle = 'rgba(14, 12, 10, 0.86)';
    ctx.strokeStyle = '#48c78e';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(cx - 185, cy - 52, 370, 104, 12);
    ctx.fill();
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 18px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.fillStyle = '#48c78e';
    ctx.fillText('ALL PUZZLES SOLVED!', cx, cy - 18);

    ctx.font = '13px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.fillStyle = '#f3d474';
    ctx.fillText('Master Horologist — Planimeter Calibrated', cx, cy + 8);

    ctx.fillStyle = 'rgba(255, 255, 255, 0.8)';
    ctx.fillText('Press R to Play Again', cx, cy + 30);
    ctx.restore();
}

function draw() {
    drawBackground();
    drawPocketwatchCrown();
    drawWatchInterior();
    drawGameBoundaries();
    drawHUD();
    drawStartOverlay();
    drawSuccessOverlay();
    drawLoseOverlay();
    drawWinOverlay();
}

function loop(timestamp) {
    const dt = lastTime ? (timestamp - lastTime) / 1000 : 0;
    lastTime = timestamp;

    update(dt);
    draw();
    requestAnimationFrame(loop);
}

requestAnimationFrame(loop);
