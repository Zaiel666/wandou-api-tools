import {forward} from '../../lib/forward.mjs';
export default (request,context) => forward(request,process.env,context.ip);
export const config = {path:'/*',preferStatic:false};
