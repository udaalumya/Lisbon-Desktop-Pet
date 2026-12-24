window.MikoChatInput = (() => {
  function createChatInputController(inputEl, { onOpenChange, onSubmit }) {
    function isOpen() {
      return !inputEl.hidden;
    }

    function setOpen(open) {
      inputEl.hidden = !open;
      if (onOpenChange) onOpenChange(open);
      if (open) inputEl.focus();
    }

    inputEl.addEventListener('keydown', async (e) => {
      if (e.key === 'Escape') {
        setOpen(false);
        return;
      }
      if (e.key !== 'Enter' || !inputEl.value.trim()) return;
      const text = inputEl.value.trim();
      inputEl.value = '';
      if (onSubmit) await onSubmit(text);
      setOpen(false);
    });

    return { isOpen, setOpen };
  }

  return { createChatInputController };
})();
