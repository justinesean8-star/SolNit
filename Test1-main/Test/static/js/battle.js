// ═══════════════════════════════════════════════════════
//  Python Dungeon Quest — Battle Engine (Bullet Time Action & Tilemap)
// ═══════════════════════════════════════════════════════

const canvas  = document.getElementById('gameCanvas');
const ctx     = canvas.getContext('2d');
const combatL = document.getElementById('combatLayer');

// ── Hero Classes ──
const HEROES = {
  knight: { name:'KNIGHT', img:'knight', maxHp:120, atk:20, timerBonus:10, hints:0, critChance:0.1, speed: 200 },
  fish:   { name:'FISH MAGE', img:'fish', maxHp:70, atk:35, timerBonus:0, hints:2, critChance:0.15, speed: 220 },
  rogue:  { name:'ROGUE', img:'knight', maxHp:85, atk:25, timerBonus:0, hints:0, critChance:0.35, tint:'#bf5fff', speed: 260 },
  knight2:{ name:'ELITE KNIGHT', img:'knight2', maxHp:150, atk:25, timerBonus:5, hints:1, critChance:0.2, speed: 210 },
};

const ENEMY_STATS = {
  Charger: { hp:60,  dmg:10, scale:0.39, reward:20, speed: 80, fireRate: 2.0 },
  Mummy:   { hp:80,  dmg:15, scale:0.39, reward:35, speed: 60, fireRate: 1.5 },
  Ranger:  { hp:70,  dmg:15, scale:0.39, reward:45, speed: 90, fireRate: 1.0 },
  Tower:   { hp:120, dmg:25, scale:0.45, reward:60, speed: 30, fireRate: 0.8 },
};

const STAGE_WAVES = [
  ['Charger','Mummy','Ranger'],
  ['Charger','Ranger'],
  ['Mummy','Ranger'],
  ['Charger','Mummy','Ranger'],
  ['Mummy','Ranger','Tower'],
  ['Ranger','Tower'],
  ['Charger','Mummy','Ranger','Tower'],
  ['Tower','Tower'],
];

// ── Asset Paths ──
const IMG_SRC = {
  knight: '/static/image/Characters/Knight.png',
  fish:   '/static/image/Characters/Fish.png',
  knight2:'/static/image/Characters/Knight_1.webp',
  pistol: '/static/image/OldPistol.png',
  bullet: '/static/image/OldPistolBullet.png',
  Charger:'/static/image/Enemy/Charger.png',
  Mummy:  '/static/image/Enemy/Mummy.png',
  Ranger: '/static/image/Enemy/Ranger.png',
  Tower:  '/static/image/Enemy/Tower.png',
};
const IMGS = {};

function loadImg(key, src) {
  return new Promise(res => {
    const i = new Image();
    i.onload = () => { IMGS[key] = i; res(); };
    i.onerror = res;
    i.src = src;
  });
}

let MAP_COLS = 22;
let MAP_ROWS = 16;
let TS = 40; // Tile Size
let offsetX = 0;
let offsetY = 0;

let TMX = null;
let TMX_IMGS = {};

async function loadTmxMap() {
  const r = await fetch('/static/maps/D2.json');
  TMX = await r.json();
  
  const promises = TMX.tilesets.map(ts => {
    return new Promise(res => {
      const i = new Image();
      i.onload = () => { TMX_IMGS[ts.name] = i; res(); };
      i.onerror = res;
      i.src = '/static/image/' + ts.image.split('/').pop(); 
    });
  });
  await Promise.all(promises);
  
  MAP_COLS = TMX.width;
  MAP_ROWS = TMX.height;
  resize();
}

// ── Game State ──
const heroKey  = localStorage.getItem('hero') || 'knight';
const heroData = HEROES[heroKey] || HEROES.knight;

let G = {
  stage: 1,
  heroHp: heroData.maxHp,
  heroExp: 0, heroLevel: 1, expToNext: 100,
  enemyHp: 60, enemyMaxHp: 60, enemyType: 'Charger',
  questionId: null, hint: '',
  hintsLeft: heroData.hints,
  difficulty: localStorage.getItem('difficulty') || 'beginner',
  timerMax: 30 + heroData.timerBonus,
  timerLeft: 30 + heroData.timerBonus,
  timerInterval: null,
  busy: false,
  waveIdx: 0,
  wave: ['Charger','Mummy'],
  timeScale: 1.0,
};

// ── Animation & Physics State ──
let A = {
  heroX: 11 * 40, heroY: 10 * 40, // Default spawn in center (will adjust to TS on resize)
  enemyX: 11 * 40, enemyY: 3 * 40,
  heroDirX: 1, enemyDirX: -1,
  heroShake:0, enemyShake:0,
  heroFlash:0, enemyFlash:0,
  bullets:[], particles:[],
  enemyFireCooldown: 0,
  heroWalk:0, enemyBob:0,
  torchFlicker: Math.random() * Math.PI * 2,
  enemyScale: 1.0, enemyAlpha: 1.0,
  enemyDying: false, enemySpawning: false,
  lastTime: performance.now(),
};

// ── Input State ──
const keys = { w:false, a:false, s:false, d:false, ArrowUp:false, ArrowDown:false, ArrowLeft:false, ArrowRight:false };
let editorFocused = false;

window.addEventListener('keydown', e => { if (keys.hasOwnProperty(e.key)) keys[e.key] = true; });
window.addEventListener('keyup', e => { if (keys.hasOwnProperty(e.key)) keys[e.key] = false; });

const codeEditor = document.getElementById('codeEditor');
codeEditor.addEventListener('focus', () => {
  editorFocused = true;
  G.timeScale = 0.15;
  document.getElementById('arena').classList.add('bullet-time-active');
  document.getElementById('bulletTimeOverlay').classList.remove('hidden');
});
codeEditor.addEventListener('blur', () => {
  editorFocused = false;
  G.timeScale = 1.0;
  document.getElementById('arena').classList.remove('bullet-time-active');
  document.getElementById('bulletTimeOverlay').classList.add('hidden');
});

// ── Canvas resize ──
function resize() {
  const ar = document.getElementById('arena');
  canvas.width  = ar.clientWidth;
  canvas.height = ar.clientHeight;
  
  // Calculate tile size and centering offsets
  TS = Math.floor(Math.min(canvas.width / MAP_COLS, canvas.height / MAP_ROWS));
  offsetX = Math.floor((canvas.width - MAP_COLS * TS) / 2);
  offsetY = Math.floor((canvas.height - MAP_ROWS * TS) / 2);

  // If first time, adjust positions
  if (A.heroX === 11 * 40) {
    A.heroX = 11 * TS;
    A.heroY = 10 * TS;
    A.enemyX = 11 * TS;
    A.enemyY = 3 * TS;
  }
}
window.addEventListener('resize', resize);

// ── Tilemap Rendering ──
function drawBg() {
  ctx.fillStyle = '#080b14';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  if (!TMX) return;

  TMX.layers.forEach(layer => {
    if (layer.name === 'Meta') return;
    
    for (let i = 0; i < layer.data.length; i++) {
      let gid = layer.data[i] & 0x0FFFFFFF;
      if (gid === 0) continue;
      
      let ts = null;
      for (let j = TMX.tilesets.length - 1; j >= 0; j--) {
        if (gid >= TMX.tilesets[j].firstgid) { ts = TMX.tilesets[j]; break; }
      }
      if (!ts) continue;
      
      const img = TMX_IMGS[ts.name];
      if (!img) continue;
      
      const localId = gid - ts.firstgid;
      const cols = Math.floor(ts.imagewidth / ts.tilewidth);
      const srcX = (localId % cols) * ts.tilewidth;
      const srcY = Math.floor(localId / cols) * ts.tileheight;
      
      const c = i % TMX.width;
      const r = Math.floor(i / TMX.width);
      
      const destX = offsetX + c * TS;
      const drawW = TS * (ts.tilewidth / TMX.tilewidth);
      const drawH = TS * (ts.tileheight / TMX.tileheight);
      const destY = offsetY + r * TS + TS - drawH; // Anchor bottom-left
      
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(img, srcX, srcY, ts.tilewidth, ts.tileheight, destX, destY, drawW, drawH);
    }
  });
}

// ── Collision Detection ──
function isSolid(x, y, radius = 0) {
  if (!TMX) return true;
  
  const points = [
    {cx: x - radius, cy: y - radius},
    {cx: x + radius, cy: y - radius},
    {cx: x - radius, cy: y + radius},
    {cx: x + radius, cy: y + radius}
  ];
  
  const metaLayer = TMX.layers.find(l => l.name === 'Meta');
  if (!metaLayer) return false;

  for (let p of points) {
    const c = Math.floor(p.cx / TS);
    const r = Math.floor(p.cy / TS);
    if (c < 0 || c >= MAP_COLS || r < 0 || r >= MAP_ROWS) return true;
    
    const idx = r * MAP_COLS + c;
    if ((metaLayer.data[idx] & 0x0FFFFFFF) !== 0) return true;
  }
  return false;
}

// ── Sprite rendering ──
function drawSprite(img, x, y, scale, flipX, shakeAmt, flashAmt, tint) {
  if (!img) return;
  const sx = offsetX + x + (shakeAmt > 0 ? (Math.random() - 0.5) * shakeAmt * 2 : 0);
  const sy = offsetY + y + (shakeAmt > 0 ? (Math.random() - 0.5) * shakeAmt * 0.4 : 0);
  const iw = img.width * scale, ih = img.height * scale;

  ctx.save();
  ctx.translate(sx, sy);
  if (flipX) ctx.scale(-1, 1);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(img, -iw / 2, -ih, iw, ih);

  if (flashAmt > 0) {
    ctx.globalCompositeOperation = 'source-atop';
    ctx.globalAlpha = flashAmt;
    ctx.fillStyle = tint || '#ffffff';
    ctx.fillRect(-iw / 2, -ih, iw, ih);
  }
  ctx.restore();
}

function drawWeapon(x, y, flipX) {
  const img = IMGS.pistol;
  const heroI = IMGS[heroData.img];
  if (!img || !heroI) return;
  const scale = heroData.img === 'knight2' ? 0.15 : 0.48;
  const iH = heroI.height * scale, iW = heroI.width * scale;
  const handX = offsetX + x + (flipX ? -1 : 1) * iW * 0.22;
  const handY = offsetY + y - iH * 0.35;
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.translate(handX, handY);
  if (flipX) ctx.scale(-1, 1);
  ctx.scale(0.48, 0.48); // keep pistol constant size
  ctx.drawImage(img, -img.width / 2, -img.height / 2, img.width, img.height);
  ctx.restore();
}

function spawnBullet(fromX, fromY, toX, toY, isHero, isHoming = false) {
  const dx = toX - fromX, dy = toY - fromY;
  const len = Math.sqrt(dx * dx + dy * dy) || 1;
  const spd = isHero ? 800 : 250; // pixels per second
  const hX2 = fromX, hY2 = fromY - 30; // Approx gun/chest height
  A.bullets.push({ 
    x: hX2, y: hY2, 
    vx: dx / len * spd, vy: dy / len * spd, 
    life: 2.5, isHero, isHoming 
  });
}

function drawBullets(dt) {
  for (let i = A.bullets.length - 1; i >= 0; i--) {
    const b = A.bullets[i];
    
    if (b.isHoming && !A.enemyDying && !A.enemySpawning) {
      const ex = A.enemyX, ey = A.enemyY - 30;
      const dx = ex - b.x, dy = ey - b.y;
      const dist = Math.sqrt(dx*dx + dy*dy) || 1;
      const spd = Math.sqrt(b.vx*b.vx + b.vy*b.vy);
      b.vx = b.vx * 0.8 + (dx/dist * spd) * 0.2;
      b.vy = b.vy * 0.8 + (dy/dist * spd) * 0.2;
    }

    b.x += b.vx * dt; 
    b.y += b.vy * dt; 
    b.life -= dt;
    
    // Check wall collision
    const hitWall = isSolid(b.x, b.y, 4);

    const img = IMGS.bullet;
    if (img && !hitWall) {
      ctx.save();
      ctx.imageSmoothingEnabled = false;
      ctx.translate(offsetX + b.x, offsetY + b.y);
      ctx.rotate(Math.atan2(b.vy, b.vx));
      if (!b.isHero) ctx.filter = 'hue-rotate(180deg) saturate(2)'; 
      ctx.drawImage(img, -img.width * 0.9, -img.height * 0.9, img.width * 1.8, img.height * 1.8);
      ctx.restore();
    } else if (!hitWall) {
      ctx.fillStyle = b.isHero ? '#ffd700' : '#ff4444';
      ctx.beginPath(); ctx.arc(offsetX + b.x, offsetY + b.y, 6, 0, Math.PI * 2); ctx.fill();
    }
    
    // Hit detection
    let hitEntity = false;
    if (b.isHero && !hitWall) {
      if (!A.enemyDying && !A.enemySpawning && Math.abs(b.x - A.enemyX) < 35 && Math.abs(b.y - (A.enemyY - 30)) < 45) {
        hitEntity = true;
        doEnemyDamage(b.isHoming ? 15 : 5);
      }
    } else if (!hitWall) {
      if (Math.abs(b.x - A.heroX) < 20 && Math.abs(b.y - (A.heroY - 30)) < 35) {
        hitEntity = true;
        doHeroDamage(10);
      }
    }

    if (hitEntity || hitWall || b.life <= 0) {
      if (hitEntity || hitWall) spawnExplosion(offsetX + b.x, offsetY + b.y, !b.isHero);
      A.bullets.splice(i, 1);
    }
  }
}

function spawnExplosion(x, y, isRed) {
  const cols = isRed ? ['#ff4444','#cc2222','#ff8888'] : ['#ffd700','#ff8c00','#fff200'];
  for (let i = 0; i < 15; i++) {
    const angle = Math.random() * Math.PI * 2;
    const spd = 50 + Math.random() * 150;
    A.particles.push({
      x, y, vx: Math.cos(angle) * spd, vy: Math.sin(angle) * spd,
      life: 0.2 + Math.random() * 0.3, maxLife: 0.5,
      r: 2 + Math.random() * 4,
      color: cols[Math.floor(Math.random() * cols.length)]
    });
  }
}

function drawParticles(dt) {
  for (let i = A.particles.length - 1; i >= 0; i--) {
    const p = A.particles[i];
    p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt;
    if (p.life <= 0) { A.particles.splice(i, 1); continue; }
    const alpha = p.life / p.maxLife;
    ctx.save(); ctx.globalAlpha = alpha; ctx.fillStyle = p.color;
    ctx.beginPath(); ctx.arc(p.x, p.y, p.r * alpha, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }
}

function flashScreen(cls) {
  const el = document.getElementById('screenFlash');
  el.className = 'screen-flash ' + cls;
  el.style.opacity = '1';
  setTimeout(() => { el.style.opacity = '0'; el.className = 'screen-flash'; }, 140);
}

function combatText(text, x, y, cls) {
  const el = document.createElement('div');
  el.className = 'combat-text ' + cls;
  el.textContent = text;
  el.style.left = x + 'px'; el.style.top = y + 'px';
  combatL.appendChild(el);
  setTimeout(() => el.remove(), 1500);
}

function updateHUD() {
  const hero = heroData;
  const hPct = Math.max(0, G.heroHp / hero.maxHp * 100);
  const hBar = document.getElementById('heroHpBar');
  hBar.style.width = hPct + '%';
  document.getElementById('heroHpText').textContent = Math.max(0,Math.floor(G.heroHp))+'/'+hero.maxHp;
  document.getElementById('heroName').textContent   = hero.name;

  const ePct = Math.max(0, G.enemyHp / G.enemyMaxHp * 100);
  document.getElementById('enemyHpBar').style.width = ePct + '%';
  document.getElementById('enemyHpText').textContent = Math.max(0,Math.floor(G.enemyHp))+'/'+G.enemyMaxHp;
  document.getElementById('enemyName').textContent   = G.enemyType.toUpperCase();

  const expPct = Math.min(100, G.heroExp / G.expToNext * 100);
  document.getElementById('expBar').style.width = expPct + '%';
  document.getElementById('expText').textContent = 'EXP: '+G.heroExp+'/'+G.expToNext;
  document.getElementById('stageLabel').textContent = 'STAGE ' + G.stage;
}

function startTimer() {
  clearInterval(G.timerInterval);
  G.timerLeft = G.timerMax;
  tickTimer();
  G.timerInterval = setInterval(() => {
    if (G.busy) return;
    G.timerLeft -= G.timeScale; 
    tickTimer();
    if (G.timerLeft <= 0) { clearInterval(G.timerInterval); timeExpired(); }
  }, 1000);
}

function tickTimer() {
  const circ = 100.5;
  const offset = circ * (1 - Math.max(0, G.timerLeft) / G.timerMax);
  document.getElementById('timerArc').style.strokeDashoffset = offset;
  document.getElementById('timerText').textContent = Math.ceil(Math.max(0, G.timerLeft));
  document.getElementById('timerRing').classList.toggle('timer-urgent', G.timerLeft <= 8);
}

function timeExpired() {
  if (G.busy) return;
  doHeroDamage(25);
  setTimeout(loadQuestion, 1800);
}

async function loadQuestion() {
  hideResult();
  document.getElementById('codeEditor').value = '';
  document.getElementById('hintBox').classList.add('hidden');
  try {
    const r  = await fetch('/api/question?difficulty=' + G.difficulty);
    const d  = await r.json();
    G.questionId = d.id;
    G.hint       = d.hint;
    document.getElementById('questionText').textContent = d.question;
    document.getElementById('diffBadge').textContent   = d.difficulty.toUpperCase();
    document.getElementById('enemyBadge').textContent  = 'vs ' + G.enemyType.toUpperCase();
    startTimer();
  } catch(e) {
    document.getElementById('questionText').textContent = 'Error loading question.';
  }
}

// ── Combat Logic ──
async function submitCode() {
  if (G.busy) return;
  const code = document.getElementById('codeEditor').value.trim();
  if (!code) { alert('Write Python code first!'); return; }
  G.busy = true;
  clearInterval(G.timerInterval);
  document.getElementById('btn-submit').disabled = true;
  
  try {
    const res  = await fetch('/api/submit', {
      method:'POST', headers:{'Content-Type':'application/json'},
      body: JSON.stringify({ question_id: G.questionId, code })
    });
    const data = await res.json();
    
    document.getElementById('codeEditor').blur();
    
    if (data.correct) {
      showResult(true, '✅ Correct! Unleashing Magic!', '', '');
      let count = 0;
      const barrage = setInterval(() => {
        const offsetAngle = (Math.random() - 0.5) * Math.PI;
        const tx = A.heroX + Math.cos(offsetAngle)*100;
        const ty = A.heroY - 40 + Math.sin(offsetAngle)*100;
        spawnBullet(A.heroX, A.heroY, tx, ty, true, true);
        count++;
        if (count > 12) clearInterval(barrage);
      }, 80);
      
      G.heroExp += data.exp_reward || 0;
      updateHUD();
      setTimeout(loadQuestion, 2000);
    } else {
      showResult(false, data.error || 'Wrong answer!', data.actual, data.expected);
      doHeroDamage(30);
      setTimeout(loadQuestion, 2000);
    }
  } catch(e) {
    doHeroDamage(20);
  } finally {
    document.getElementById('btn-submit').disabled = false;
    G.busy = false;
  }
}

function doHeroDamage(amt) {
  G.heroHp -= amt;
  A.heroShake = 15; A.heroFlash = 10;
  flashScreen('flash-red');
  spawnExplosion(offsetX + A.heroX, offsetY + A.heroY - 40, true);
  combatText('-' + amt, offsetX + A.heroX - 20, offsetY + A.heroY - 80, 'dmg-hero');
  updateHUD();
  if (G.heroHp <= 0) { setTimeout(gameOver, 700); }
}

function doEnemyDamage(amt) {
  if (A.enemyDying || A.enemySpawning) return;
  G.enemyHp -= amt;
  if (G.enemyHp < 0) G.enemyHp = 0;
  A.enemyShake = 10; A.enemyFlash = 5;
  combatText('-' + amt, offsetX + A.enemyX - 20 + Math.random()*40, offsetY + A.enemyY - 80 + Math.random()*20, 'dmg-enemy');
  updateHUD();
  
  if (G.enemyHp <= 0 && !A.enemyDying) {
    A.enemyDying = true;
    G.heroExp += ENEMY_STATS[G.enemyType]?.reward || 20;
    updateHUD();
    setTimeout(enemyDied, 200);
  }
}

function enemyDied() {
  A.enemyScale = 1.0; A.enemyAlpha = 1.0;
  let frame = 0;
  const dying = setInterval(() => {
    frame++;
    A.enemyScale = Math.max(0, 1.0 - frame / 20);
    A.enemyAlpha = Math.max(0, 1.0 - frame / 18);
    if (frame >= 20) {
      clearInterval(dying);
      A.enemyDying = false; A.enemyScale = 1.0; A.enemyAlpha = 1.0;
      spawnNextEnemy();
    }
  }, 25);
}

function spawnNextEnemy() {
  G.waveIdx++;
  if (G.waveIdx >= G.wave.length) { stageClear(); return; }
  const nextName = G.wave[G.waveIdx];
  const s = ENEMY_STATS[nextName] || ENEMY_STATS.Charger;
  G.enemyType = nextName; G.enemyHp = s.hp; G.enemyMaxHp = s.hp;
  updateHUD();
  document.getElementById('enemyBadge').textContent = 'vs ' + nextName.toUpperCase();

  A.enemySpawning = true;
  A.enemyX = 11 * TS;
  A.enemyY = 3 * TS; // Spawn at top hallway safely
  A.enemyAlpha = 0;
  let sf = 0;
  const spawning = setInterval(() => {
    sf++;
    A.enemyY += (2 * TS) / 20; // slide down
    A.enemyAlpha = Math.min(1, sf / 10);
    if (sf >= 20) {
      clearInterval(spawning);
      A.enemySpawning = false; A.enemyAlpha = 1.0;
    }
  }, 25);
}

function skipQuestion() {
  if (G.busy) return;
  document.getElementById('codeEditor').blur();
  clearInterval(G.timerInterval);
  doHeroDamage(20);
  setTimeout(loadQuestion, 1500);
}

function showHint() {
  if (heroData.hints > 0 && G.hintsLeft <= 0) return;
  if (heroData.hints > 0) G.hintsLeft--;
  const box = document.getElementById('hintBox');
  box.textContent = '💡 ' + G.hint;
  box.classList.remove('hidden');
  document.getElementById('hintBtn').textContent = '💡 Hint (' + G.hintsLeft + ')';
}
function clearCode() { document.getElementById('codeEditor').value = ''; }
function showResult(ok, msg, actual, expected) {
  const box = document.getElementById('resultBox');
  box.classList.remove('hidden');
  document.getElementById('resultIcon').textContent = ok ? '✅' : '❌';
  const m = document.getElementById('resultMsg');
  m.textContent = msg; m.className = 'result-msg ' + (ok ? 'correct' : 'wrong');
  document.getElementById('resultOutput').textContent = (actual ? 'Your output:\n'+actual+'\n' : '') + (expected ? 'Expected:\n'+expected : '');
}
function hideResult() { document.getElementById('resultBox').classList.add('hidden'); }

function stageClear() {
  clearInterval(G.timerInterval);
  document.getElementById('stageClearOverlay').classList.remove('hidden');
}

document.getElementById('btn-next-stage').addEventListener('click', () => {
  document.getElementById('stageClearOverlay').classList.add('hidden');
  G.stage++;
  if (G.stage > 8) { document.getElementById('victoryOverlay').classList.remove('hidden'); return; }
  const wIdx = Math.min(G.stage - 1, STAGE_WAVES.length - 1);
  G.wave = STAGE_WAVES[wIdx]; G.waveIdx = -1;
  spawnNextEnemy();
  loadQuestion();
});

function gameOver() {
  clearInterval(G.timerInterval);
  document.getElementById('gameOverOverlay').classList.remove('hidden');
}
document.getElementById('btn-restart').addEventListener('click', () => location.reload());

// ── Main Render & Physics Loop ──
function loop(timestamp) {
  const dtRaw = (timestamp - A.lastTime) / 1000 || 0;
  A.lastTime = timestamp;
  const dt = Math.min(dtRaw, 0.1) * G.timeScale; 

  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (A.heroShake > 0) A.heroShake--;
  if (A.enemyShake > 0) A.enemyShake--;
  if (A.heroFlash > 0) A.heroFlash--;
  if (A.enemyFlash > 0) A.enemyFlash--;

  // Player Movement 
  let dx = 0, dy = 0;
  if (!editorFocused) {
    if (keys.w) dy -= 1; if (keys.s) dy += 1;
    if (keys.a) dx -= 1; if (keys.d) dx += 1;
  }
  if (keys.ArrowUp) dy -= 1; if (keys.ArrowDown) dy += 1;
  if (keys.ArrowLeft) dx -= 1; if (keys.ArrowRight) dx += 1;

  if (dx !== 0 || dy !== 0) {
    const len = Math.sqrt(dx*dx + dy*dy);
    const speed = heroData.speed * dt;
    
    // Attempt movement X
    const newX = A.heroX + (dx/len) * speed;
    if (!isSolid(newX, A.heroY, TS * 0.3)) A.heroX = newX;
    
    // Attempt movement Y
    const newY = A.heroY + (dy/len) * speed;
    if (!isSolid(A.heroX, newY, TS * 0.3)) A.heroY = newY;
    
    if (dx !== 0) A.heroDirX = dx > 0 ? 1 : -1;
    A.heroWalk += 15 * dt; 
  } else {
    A.heroWalk = 0;
  }

  // Enemy AI
  if (!A.enemyDying && !A.enemySpawning) {
    const stats = ENEMY_STATS[G.enemyType] || ENEMY_STATS.Charger;
    const edx = A.heroX - A.enemyX, edy = A.heroY - A.enemyY;
    const dist = Math.sqrt(edx*edx + edy*edy);
    
    if (dist > 50) {
      const spd = stats.speed * dt;
      const nx = A.enemyX + (edx/dist) * spd;
      const ny = A.enemyY + (edy/dist) * spd;
      
      // Simple collision for enemies too
      if (!isSolid(nx, A.enemyY, TS * 0.4)) A.enemyX = nx;
      if (!isSolid(A.enemyX, ny, TS * 0.4)) A.enemyY = ny;
      
      A.enemyBob += 10 * dt;
    }
    if (edx !== 0) A.enemyDirX = edx > 0 ? 1 : -1;

    // Fire bullets
    A.enemyFireCooldown -= dt;
    if (A.enemyFireCooldown <= 0) {
      spawnBullet(A.enemyX, A.enemyY, A.heroX, A.heroY, false);
      A.enemyFireCooldown = stats.fireRate + Math.random()*0.5;
    }
  }

  // Draw Arena
  drawBg();

  // Draw Shadows
  [{ x: A.heroX, y: A.heroY }, { x: A.enemyX, y: A.enemyY }].forEach(s => {
    ctx.save(); ctx.globalAlpha = 0.28; ctx.fillStyle = '#000';
    ctx.beginPath(); ctx.ellipse(offsetX + s.x, offsetY + s.y + TS*0.4, TS*0.5, TS*0.15, 0, 0, Math.PI * 2); ctx.fill(); ctx.restore();
  });

  // Draw Hero
  const hw = Math.sin(A.heroWalk) * 4;
  drawWeapon(A.heroX, A.heroY + hw, A.heroDirX === -1);
  
  // DOM Sprite Update for animated webp support
  const hImg = IMGS[heroData.img];
  if (hImg) {
    const heroDom = document.getElementById('heroDomSprite');
    if (!heroDom.src.includes(IMG_SRC[heroData.img])) {
      heroDom.src = IMG_SRC[heroData.img];
      heroDom.classList.remove('hidden');
    }
    
    const hScale = heroData.img === 'knight2' ? 0.15 : 0.48;
    const w = hImg.width * hScale;
    const h = hImg.height * hScale;
    heroDom.style.width = w + 'px';
    heroDom.style.height = h + 'px';
    
    const sx = offsetX + A.heroX + (A.heroShake > 0 ? (Math.random() - 0.5) * A.heroShake * 2 : 0);
    const sy = offsetY + A.heroY + hw + (A.heroShake > 0 ? (Math.random() - 0.5) * A.heroShake * 0.4 : 0);
    
    heroDom.style.left = (sx - w / 2) + 'px';
    heroDom.style.top = (sy - h) + 'px';
    
    let transformStr = '';
    if (A.heroDirX === -1) transformStr += 'scaleX(-1) ';
    heroDom.style.transform = transformStr;
    
    if (A.heroFlash > 0) {
      heroDom.style.filter = 'brightness(2) sepia(1) hue-rotate(-50deg) saturate(5)';
    } else {
      heroDom.style.filter = heroData.tint ? `drop-shadow(0 0 5px ${heroData.tint})` : 'none';
    }
  }

  // Draw Enemy
  if (A.enemyAlpha > 0) {
    const eb = Math.sin(A.enemyBob) * 5;
    const enImg = IMGS[G.enemyType] || IMGS.Charger;
    const enScale = (ENEMY_STATS[G.enemyType]?.scale || 0.48) * A.enemyScale;
    ctx.save(); ctx.globalAlpha = A.enemyAlpha;
    drawSprite(enImg, A.enemyX, A.enemyY + eb, enScale, A.enemyDirX === -1, A.enemyShake, A.enemyFlash / 8, '#ff3333');
    ctx.restore();
  }

  drawBullets(dt);
  drawParticles(dt);

  requestAnimationFrame(loop);
}

// ── Init ──
async function init() {
  await loadTmxMap();
  await Promise.all(Object.entries(IMG_SRC).map(([k,s]) => loadImg(k, s)));
  G.wave = STAGE_WAVES[0]; G.waveIdx = 0;
  const s0 = ENEMY_STATS[G.wave[0]];
  G.enemyType = G.wave[0]; G.enemyHp = s0.hp; G.enemyMaxHp = s0.hp;
  updateHUD();
  requestAnimationFrame(loop);
  loadQuestion();
}

init();
