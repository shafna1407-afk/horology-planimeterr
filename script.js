const canvas = document.getElementById('canvas');
const ctx = canvas.getContext('2d');

// Set canvas dimensions
canvas.width = 800;
canvas.height = 600;

function update() {
    // Update game/animation state here
}

function draw() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    // Example: Draw a simple rectangle
    ctx.fillStyle = '#3498db';
    ctx.fillRect(50, 50, 100, 100);
}

function loop() {
    update();
    draw();
    requestAnimationFrame(loop);
}

// Start the loop
requestAnimationFrame(loop);
