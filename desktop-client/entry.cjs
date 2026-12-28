'use strict';
if(process.argv.includes('--wandou-installer')) require('./install-host.cjs');
else require('./main.js');
