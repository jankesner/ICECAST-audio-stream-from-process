nodeJS ICECAST audio stream from process:

Workflow:
	1) Run from cmd 
	2) Select the process that plays the music you want to broadcast to Icecast. 
	3) fun

Requirements:
	nodejs
	npm

install:
	npm install

usage: 
	configure stream settings in stream.js
	
	const ICECAST = {
	    host: "host.tld",
	    port: 80,
	    username: "source",
	    password: "pass",
	    mount: "/mountpoint/source",
	    bitrate: "192k"
	};

	run:
		> node stream.js 