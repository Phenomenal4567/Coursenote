export const categories = ['Lecture notes','Handout','Past questions','Textbook','Practical manual','Assignment','Study guide','Revision','Other']
export const requestCategories = ['Lecture notes','Past questions','Other material','Academic question','Incorrect resource','Broken link','Technical problem','Suggestion','General enquiry','Other']
export const requestStates = ['pending','in progress','resolved','closed','archived']
export const taskKinds = ['view','visit','download','copy','share','confirm']
export function activeWindow(start?: string|null,end?:string|null,now=Date.now()) {
  return (!start || Date.parse(start)<=now) && (!end || Date.parse(end)>now)
}
