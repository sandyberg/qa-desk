async function draw() {
  const all = (await chrome.storage.local.get("approvedArtifacts")).approvedArtifacts || {};
  const list = document.getElementById("list");
  list.textContent = "";
  const ids = Object.keys(all);
  if (!ids.length) {
    list.innerHTML = '<div class="box mute">None yet.</div>';
    return;
  }
  for (const id of ids) {
    const box = document.createElement("div");
    box.className = "box";
    const code = document.createElement("code");
    code.textContent = all[id].tabUrl || id;
    const when = document.createElement("div");
    when.className = "mute";
    when.textContent = `Allowed ${new Date(all[id].approvedAt).toLocaleString()}`;
    const btn = document.createElement("button");
    btn.textContent = "Remove";
    btn.style.marginTop = "6px";
    btn.onclick = async () => {
      const cur = (await chrome.storage.local.get("approvedArtifacts")).approvedArtifacts || {};
      delete cur[id];
      await chrome.storage.local.set({ approvedArtifacts: cur });
      draw();
    };
    box.append(code, when, btn);
    list.append(box);
  }
}
draw();
