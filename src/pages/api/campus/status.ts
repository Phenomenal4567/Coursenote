import {campusRoute,settings} from '../../../lib/campus-api'
export default campusRoute(['GET'],async(_req,res)=>{
  const {support,maintenance,voice,upload_mb}=await settings()
  res.json({support,maintenance,voice,upload_mb})
})
