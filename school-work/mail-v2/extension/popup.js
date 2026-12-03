const selected = document.getElementById('selected');
const status = document.getElementById('status');
const copy = document.getElementById('copy');
document.getElementById('read').addEventListener('click', async () => {
  selected.value = '';
  copy.disabled = true;
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const [result] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => String(window.getSelection() || '').trim().slice(0, 15000)
    });
    selected.value = result?.result || '';
    copy.disabled = !selected.value;
    status.textContent = selected.value ? '선택 텍스트를 읽었습니다.' : '텍스트를 먼저 선택하세요.';
  } catch {
    status.textContent = '탭에서 선택을 읽을 수 없습니다. 문서 뷰어 또는 브라우저 권한을 확인하세요.';
  }
});
copy.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(selected.value);
    status.textContent = '복사했습니다.';
  } catch {
    selected.select();
    status.textContent = '브라우저에서 복사를 차단했습니다. Ctrl+C를 사용하세요.';
  }
});
