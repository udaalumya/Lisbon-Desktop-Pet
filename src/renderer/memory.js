const factsEl = document.getElementById('facts');
const emptyEl = document.getElementById('empty');
const histCountEl = document.getElementById('histCount');
const clearHistoryBtn = document.getElementById('clearHistory');

function render(snapshot) {
  const facts = snapshot.facts || [];
  const history = snapshot.history || [];
  histCountEl.textContent = String(history.length);

  factsEl.innerHTML = '';
  emptyEl.hidden = facts.length > 0;

  facts.forEach((fact, idx) => {
    const li = document.createElement('li');
    const span = document.createElement('span');
    span.textContent = `${idx + 1}. ${fact}`;

    const btn = document.createElement('button');
    btn.className = 'danger';
    btn.textContent = 'Delete';
    btn.addEventListener('click', async () => {
      const updated = await window.pet.deleteFact(idx);
      render(updated);
    });

    li.appendChild(span);
    li.appendChild(btn);
    factsEl.appendChild(li);
  });
}

clearHistoryBtn.addEventListener('click', async () => {
  const updated = await window.pet.clearHistory();
  render(updated);
});

window.pet.getMemory().then(render);
window.pet.onMemoryUpdated(render);
