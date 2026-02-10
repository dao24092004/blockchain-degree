const express = require('express');
const router = express.Router();
const degreeController = require('../controllers/degreeController');
const multer = require('multer');
const upload = multer({ storage: multer.memoryStorage() });

router.post('/generate-pdf', degreeController.generatePDF);
router.post('/commit', degreeController.commitChain);
router.post('/verify-file', upload.single('file'), degreeController.verifyFile);
router.get('/info', degreeController.getBlockchainInfo);

module.exports = router;