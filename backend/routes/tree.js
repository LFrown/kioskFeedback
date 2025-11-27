const express = require('express');
const { db } = require('../services/database');
const { MESSAGES } = require('../config/constants');

const router = express.Router();

// Get tree data - ONLY CURRENT YEAR VISITORS
router.get('/', (req, res) => {
    const currentYear = new Date().getFullYear();
    
    db.all(`
        SELECT name, visit_count, last_visit 
        FROM users 
        WHERE strftime('%Y', last_visit) = ?
        ORDER BY last_visit DESC
        LIMIT 500
    `, [currentYear.toString()], (err, rows) => {
        if (err) {
            console.error('❌ Error getting tree data:', err);
            return res.status(500).json({ error: MESSAGES.ERROR.DATABASE_ERROR });
        }
        
        console.log(`🌳 Tree data: ${rows.length} visitors from ${currentYear}`);
        res.json(rows);
    });
});

module.exports = router;