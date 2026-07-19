# Problem describe

My client is an English teacher. her painpoint is she has to chat with chatGPT to brainstorm create an English personalized course plan, then expand each part of the course to levels, and at each level generate a clear slide instructions and paste to gamma.
This loop is timeconsuming as she has to do go back and forth after finish chating.

# Proposed solution

- an all in one local application with web UI that allow to chat with AI, chatGPT - like, when she finalized which idea is good for her, proceed on multiply the lessons instructions and send them sequentially to gamma api.
- course has multiple levels, levels has multiple lesson depends on client
- The app should able to learn from the user feedback and improve, while guarantee the speed of respond.

# Attempted and failed solution + why

- version 1: made an local website with backend running claude sdk and has some tweaks to set course parameters with a simple prompt system. the problem is this doesn't allow user to chat to brainstorm or the system response quality improve over time.
- version 2: switched full to an agent-based system with the head_academic orchestrated every tasks, has and update agent to run for update. detailed in legacy/head_academicv2 folder. problem: it takes too long to return the answer, give the user a feeling that this program is lag.

# New design:

- The new app should has only one agent with simple corpus and has full control to the given folder, allow it to modify files, folder.
- Has chatting mechanism chat-gpt like interms of reponding tone and memory, extending ability to read local files.
- It should has short-term (cache) for quick respond and long-term memory to reflect to learn and improve.
- Memory should be arranged in simple RAG using .md and connecting file obsidian-like.
