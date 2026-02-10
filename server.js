require('dotenv').config();
const express = require('express');
const cors = require('cors');
const bodyParser = require('body-parser');
const degreeRoutes = require('./routes/degreeRoutes');

const app = express();
const PORT = process.env.PORT || 3001;

app.use(cors());
// Tăng giới hạn payload để nhận/trả file base64 lớn
app.use(bodyParser.json({ limit: '50mb' }));
app.use(bodyParser.urlencoded({ limit: '50mb', extended: true }));

app.use('/api/degree', degreeRoutes);

app.get('/', (req, res) => res.send('Blockchain Service is running...'));

app.listen(PORT, () => {
    console.log(`🚀 Node.js Worker running on port ${PORT}`);
});